import BillingHistory from "../models/BillingHistory.js";
import User from "../models/User.js";
import Stripe from "stripe";
import appError from "../utils/appError.js";
import PaymentMethod from "../models/PaymentMethod.js";

const stripeEndPointSecretKey = process.env.STRIPE_WEBHOOK_SECRET;
const stripe = Stripe(process.env.STRIPE_SECRET_KEY);
// Plan and Pricing Lookup
const lookupPrices = {
  starter: {
    priceId: process.env.STRIPE_STARTER_PLAN,
    credits: 150,
    amount: 0,
    emailCost: 2,
    phoneCost: 10,
  },
  basic: {
    priceId: process.env.STRIPE_BASIC_PLAN,
    credits: 1000,
    amount: 35,
    mode: "monthly",
    emailCost: 2,
    phoneCost: 10,
  },
  professional: {
    priceId: process.env.STRIPE_PROFESSIONAL_PLAN,
    credits: 3000,
    amount: 99,
    mode: "monthly",
    emailCost: 1.5,
    phoneCost: 8,
  },
  enterprise: {
    priceId: process.env.STRIPE_ENTERPRISE_PLAN,
    credits: 10000,
    amount: 299,
    mode: "monthly",
    emailCost: 1,
    phoneCost: 5,
  },
  basic_annual: {
    priceId: process.env.STRIPE_BASIC_PLAN_ANNUAL,
    credits: 12000,
    amount: 240,
    mode: "yearly",
    emailCost: 2,
    phoneCost: 10,
  },
  professional_annual: {
    priceId: process.env.STRIPE_PROFESSIONAL_PLAN_ANNUAL,
    credits: 36000,
    amount: 950,
    mode: "yearly",
    emailCost: 1.5,
    phoneCost: 8,
  },
  enterprise_annual: {
    priceId: process.env.STRIPE_ENTERPRISE_PLAN_ANNUAL,
    credits: 120000,
    amount: 2870,
    mode: "yearly",
    emailCost: 1,
    phoneCost: 5,
  },
};

// **Checkout Handler**
export const stripeCheckout = async (req, res) => {
  if (req.method === "POST") {
    const { planId } = req.body;

    if (!lookupPrices[planId]) {
      return res.status(400).json({ error: "Invalid plan" });
    }

    const user = await User.findById(req.user.id);
    let customerId = user.stripeCustomerId;
    if (!customerId) {
      const customer = await stripe.customers.create({
        email: user.email,
        name: user.name,
      });
      customerId = customer.id;
      user.stripeCustomerId = customerId;
      await user.save();
    }

    try {
      const session = await stripe.checkout.sessions.create({
        payment_method_types: ["card"],
        customer: customerId,
        mode: "subscription",
        line_items: [
          {
            price: lookupPrices[planId].priceId,
            quantity: 1,
          },
        ],
         success_url: `${process.env.STRIPE_REDIRECT_URL}/payment-success?session_id={CHECKOUT_SESSION_ID}`,
        cancel_url: `${process.env.STRIPE_REDIRECT_URL}/dashboard/pricing-plan`,

        metadata: {
          userId: req.user.id,
          planId,
          mode: lookupPrices[planId].mode,
          planCredits: lookupPrices[planId].credits,
        },
      });

      // Update the user's subscription plan in the database

      res.status(200).json({ url: session.url });
    } catch (error) {
      console.error("Stripe session error:", error);
      res.status(500).json({ error: "Internal server error" });
    }
  } else {
    res.setHeader("Allow", "POST");
    res.status(405).end("Method Not Allowed");
  }
};

// **Handle Stripe Webhook**
export const handleStripeWebhook = async (req, res) => {
  const sig = req.headers["stripe-signature"];
  const body = req.body;

  let event;
  try {
    event = stripe.webhooks.constructEvent(body, sig, stripeEndPointSecretKey);
  } catch (err) {
    console.error("❌ Webhook signature verification failed:", err.message);
    return res.status(400).send(`Webhook Error: ${err.message}`);
  }

  console.log(`📨 Received event: ${event.type}`);

  switch (event.type) {
    case "checkout.session.completed": {
      const session = event.data.object;
      console.log("✅ Webhook triggered: checkout.session.completed");
      console.log(session, "this is the session that we have now");
      
      try {
        const userId = session.metadata.userId;
        const planId = session.metadata.planId;
        const amount = Math.round(session.amount_total / 100);
        const mode = session.metadata.mode;
        const planCredits = session.metadata.planCredits;
        const invoiceId = session.id;
        const subscriptionId = session.subscription;

        if (!userId || !planId || !lookupPrices[planId]) {
          console.error("❌ Missing or invalid metadata");
          return res.status(400).json({ success: false, message: "Invalid metadata" });
        }

        const user = await User.findById(userId);
        if (!user) {
          console.error("❌ User not found:", userId);
          return res.status(404).json({ success: false, message: "User not found" });
        }

        if (!user.stripeCustomerId && session.customer) {
          user.stripeCustomerId = session.customer;
        }

        const subscription = await stripe.subscriptions.retrieve(subscriptionId);
        const dueDate = new Date(subscription.current_period_end * 1000);
        console.log("Next billing date from Stripe:", dueDate);

        const creditsToAdd = lookupPrices[planId]?.credits;
        if (!creditsToAdd) {
          return res.status(400).json({ success: false, message: "Invalid plan credits" });
        }

        console.log("planCredits", planCredits);
        user.credits += creditsToAdd;
        user.planName = planId;
        user.planPrice = amount;
        user.planMode = mode;
        user.planCredits = Number(planCredits);
        user.stripePlanDueDate = dueDate;
        user.stripeSubscriptionId = subscriptionId;
        user.stripeWebhookProcessed = true;
        await user.save();

        await User.updateMany(
          { adminId: user._id },
          {
            $inc: { credits: creditsToAdd },
            $set: {
              planName: planId,
              planPrice: amount,
              planMode: mode,
              planCredits: planCredits,
              stripePlanDueDate: dueDate,
            },
          }
        );

        if (subscription.default_payment_method) {
          try {
            const paymentMethod = await stripe.paymentMethods.retrieve(subscription.default_payment_method);
            
            const existingPM = await PaymentMethod.findOne({ 
              paymentMethodId: paymentMethod.id,
              userId: user._id 
            });

            if (!existingPM) {
              const userPaymentMethodCount = await PaymentMethod.countDocuments({ userId: user._id });
              
              await PaymentMethod.create({
                userId: user._id,
                paymentMethodId: paymentMethod.id,
                brand: paymentMethod.card.brand,
                last4: paymentMethod.card.last4,
                expMonth: paymentMethod.card.exp_month,
                expYear: paymentMethod.card.exp_year,
                isDefault: userPaymentMethodCount === 0
              });
              
              console.log(`💳 Saved payment method ${paymentMethod.id} for user ${user.email}`);
            }
          } catch (pmError) {
            console.error("Error saving payment method:", pmError);
          }
        }

        const invoices = await stripe.invoices.list({
          customer: user.stripeCustomerId,
          limit: 5,
        });

        const latestInvoice = invoices.data.find((inv) => inv.invoice_pdf);
        const pdfUrl = latestInvoice?.invoice_pdf || "";
        console.log(pdfUrl, "////////////");

        const newBilling = await BillingHistory.create({
          userId,
          planId,
          amount: amount,
          invoiceId,
          dueDate: dueDate,
          invoiceUrl: pdfUrl,
          status: "paid",
          type: "initial",
        });

        console.log("✅ BillingHistory Entry:", newBilling);
      } catch (err) {
        console.error("❌ Error processing checkout.session.completed:", err);
        return res.status(500).json({ success: false, message: "Webhook processing error" });
      }
      break;
    }

    case "invoice.payment_succeeded": {
      const invoice = event.data.object;
      console.log("✅ Webhook triggered: invoice.payment_succeeded");
      console.log("Billing reason:", invoice.billing_reason);

      if (invoice.billing_reason === "subscription_cycle") {
        try {
          const customerId = invoice.customer;
          const subscriptionId = invoice.subscription;
          const amountPaid = invoice.amount_paid / 100;
          const invoiceId = invoice.id;
          const invoicePdf = invoice.invoice_pdf;

          const user = await User.findOne({ stripeCustomerId: customerId });
          
          if (!user) {
            console.error("❌ User not found for customer:", customerId);
            return res.status(404).json({ success: false, message: "User not found" });
          }

          console.log(`📍 Processing renewal for user: ${user.email}`);

          const subscription = await stripe.subscriptions.retrieve(subscriptionId);
          const nextDueDate = new Date(subscription.current_period_end * 1000);

          if (invoice.payment_method_details?.card && invoice.payment_method) {
            try {
              const existingPM = await PaymentMethod.findOne({ 
                paymentMethodId: invoice.payment_method,
                userId: user._id 
              });

              if (!existingPM) {
                const paymentMethod = await stripe.paymentMethods.retrieve(invoice.payment_method);
                const userPaymentMethodCount = await PaymentMethod.countDocuments({ userId: user._id });
                
                await PaymentMethod.create({
                  userId: user._id,
                  paymentMethodId: paymentMethod.id,
                  brand: paymentMethod.card.brand,
                  last4: paymentMethod.card.last4,
                  expMonth: paymentMethod.card.exp_month,
                  expYear: paymentMethod.card.exp_year,
                  isDefault: userPaymentMethodCount === 0
                });
                
                console.log(`💳 Saved payment method from renewal for user ${user.email}`);
              }
            } catch (pmError) {
              console.error("Error saving payment method from renewal:", pmError);
            }
          }

          const creditsToAdd = lookupPrices[user.planName]?.credits || user.planCredits;
          
          if (!creditsToAdd) {
            console.error("❌ Could not determine credits to add");
            return res.status(400).json({ success: false, message: "Invalid plan credits" });
          }

          console.log(`💳 Adding ${creditsToAdd} credits for renewal`);
          user.credits += creditsToAdd;
          user.stripePlanDueDate = nextDueDate;
          user.lastRenewalDate = new Date();
          await user.save();

          await User.updateMany(
            { adminId: user._id },
            {
              $inc: { credits: creditsToAdd },
              $set: {
                stripePlanDueDate: nextDueDate,
              },
            }
          );

          const renewalBilling = await BillingHistory.create({
            userId: user._id,
            planId: user.planName,
            amount: amountPaid,
            invoiceId: invoiceId,
            dueDate: nextDueDate,
            invoiceUrl: invoicePdf,
            status: "paid",
            type: "renewal",
          });

          console.log("✅ Renewal processed successfully:", renewalBilling);
          console.log(`✅ Next billing date: ${nextDueDate}`);
        } catch (err) {
          console.error("❌ Error processing renewal:", err);
          return res.status(500).json({ success: false, message: "Renewal processing error" });
        }
      }
      break;
    }

    case "payment_method.attached": {
      const paymentMethod = event.data.object;
      console.log("💳 Payment method attached:", paymentMethod.id);
      
      try {
        const customerId = paymentMethod.customer;
        const user = await User.findOne({ stripeCustomerId: customerId });
        
        if (user) {
          const existingPM = await PaymentMethod.findOne({ 
            paymentMethodId: paymentMethod.id,
            userId: user._id 
          });

          if (!existingPM) {
            const userPaymentMethodCount = await PaymentMethod.countDocuments({ userId: user._id });
            
            await PaymentMethod.create({
              userId: user._id,
              paymentMethodId: paymentMethod.id,
              brand: paymentMethod.card.brand,
              last4: paymentMethod.card.last4,
              expMonth: paymentMethod.card.exp_month,
              expYear: paymentMethod.card.exp_year,
              isDefault: userPaymentMethodCount === 0
            });
            
            console.log(`✅ Payment method ${paymentMethod.id} saved for user ${user.email}`);
          }
        }
      } catch (err) {
        console.error("❌ Error handling payment method attached:", err);
      }
      break;
    }

    case "payment_method.detached": {
      const paymentMethod = event.data.object;
      console.log("🗑️ Payment method detached:", paymentMethod.id);
      
      try {
        const deletedPM = await PaymentMethod.findOneAndDelete({ 
          paymentMethodId: paymentMethod.id 
        });
        
        if (deletedPM && deletedPM.isDefault) {
          const nextDefault = await PaymentMethod.findOne({ 
            userId: deletedPM.userId 
          }).sort({ createdAt: -1 });
          
          if (nextDefault) {
            nextDefault.isDefault = true;
            await nextDefault.save();
            console.log(`✅ Set ${nextDefault.paymentMethodId} as new default`);
          }
        }
        
        console.log(`✅ Payment method ${paymentMethod.id} removed from database`);
      } catch (err) {
        console.error("❌ Error handling payment method detached:", err);
      }
      break;
    }

    case "customer.updated": {
      const customer = event.data.object;
      console.log("👤 Customer updated:", customer.id);
      
      try {
        const user = await User.findOne({ stripeCustomerId: customer.id });
        
        if (user && customer.invoice_settings?.default_payment_method) {
          await PaymentMethod.updateMany(
            { userId: user._id },
            { isDefault: false }
          );
          
          await PaymentMethod.updateOne(
            { paymentMethodId: customer.invoice_settings.default_payment_method },
            { isDefault: true }
          );
          
          console.log(`✅ Updated default payment method for user ${user.email}`);
        }
      } catch (err) {
        console.error("❌ Error handling customer update:", err);
      }
      break;
    }

    case "invoice.payment_failed": {
      const invoice = event.data.object;
      console.log("⚠️ Payment failed for invoice:", invoice.id);

      try {
        const customerId = invoice.customer;
        const user = await User.findOne({ stripeCustomerId: customerId });
        
        if (user) {
          await BillingHistory.create({
            userId: user._id,
            planId: user.planName,
            amount: invoice.amount_due / 100,
            invoiceId: invoice.id,
            dueDate: user.stripePlanDueDate,
            invoiceUrl: invoice.invoice_pdf,
            status: "failed",
            type: "renewal",
          });
          
          console.log(`⚠️ Payment failed for user: ${user.email} on plan: ${user.planName}`);
          
          if (user.planName !== "starter") {
            user.credits = 0;
            user.planName = "starter";
            user.planPrice = 0;
            user.planCredits = 0;
            await user.save();
            
            await User.updateMany(
              { adminId: user._id },
              {
                $set: {
                  credits: 0,
                  planName: "starter",
                  planPrice: 0,
                  planCredits: 0,
                },
              }
            );
            
            console.log(`✅ User ${user.email} downgraded to starter plan and credits removed`);
          } else {
            console.log(`ℹ️ User ${user.email} already on starter plan - no changes made`);
          }
        }
      } catch (err) {
        console.error("❌ Error handling failed payment:", err);
      }
      break;
    }

    case "customer.subscription.deleted": {
      const subscription = event.data.object;
      console.log("🚫 Subscription cancelled:", subscription.id);

      try {
        const customerId = subscription.customer;
        const user = await User.findOne({ stripeCustomerId: customerId });
        
        if (user) {
          const cancelReason = subscription.cancellation_details?.reason || "user_cancelled";
          
          if (cancelReason === "payment_failed" && user.planName !== "starter") {
            user.credits = 0;
            user.planName = "starter";
            user.planPrice = 0;
            user.planCredits = 0;
            user.stripePlanDueDate = null;
            user.stripeSubscriptionId = null;
            
            await User.updateMany(
              { adminId: user._id },
              {
                $set: {
                  credits: 0,
                  planName: "starter",
                  planPrice: 0,
                  planCredits: 0,
                  stripePlanDueDate: null,
                },
              }
            );
            
            console.log(`✅ Subscription cancelled due to payment failure. User ${user.email} downgraded to starter`);
          } else if (user.planName !== "starter") {
            user.planName = "starter";
            user.planPrice = 0;
            user.planMode = null;
            user.stripePlanDueDate = null;
            user.stripeSubscriptionId = null;
            
            await User.updateMany(
              { adminId: user._id },
              {
                $set: {
                  planName: "starter",
                  planPrice: 0,
                  planMode: null,
                  stripePlanDueDate: null,
                },
              }
            );
            
            console.log(`🚫 Subscription cancelled for user: ${user.email}`);
          } else {
            console.log(`ℹ️ User ${user.email} already on starter plan - no subscription changes needed`);
          }
          
          await user.save();
        }
      } catch (err) {
        console.error("❌ Error handling subscription deletion:", err);
      }
      break;
    }

    case "customer.subscription.updated": {
      const subscription = event.data.object;
      console.log("🔄 Subscription updated:", subscription.id);
      
      try {
        const customerId = subscription.customer;
        const user = await User.findOne({ stripeCustomerId: customerId });
        
        if (user && subscription.status === "past_due") {
          console.log(`⚠️ Subscription is past due for user: ${user.email}`);
          
          await BillingHistory.create({
            userId: user._id,
            planId: user.planName,
            amount: 0,
            invoiceId: subscription.id,
            dueDate: new Date(),
            invoiceUrl: "",
            status: "failed",
            type: "subscription_update",
          });
        }
      } catch (err) {
        console.error("❌ Error handling subscription update:", err);
      }
      break;
    }

    case "payment_intent.payment_failed": {
      const paymentIntent = event.data.object;
      console.log("❌ Payment intent failed:", paymentIntent.id);
      
      try {
        const customerId = paymentIntent.customer;
        if (customerId) {
          const user = await User.findOne({ stripeCustomerId: customerId });
          
          if (user) {
            console.log(`❌ Payment intent failed for user: ${user.email}`);
          }
        }
      } catch (err) {
        console.error("❌ Error handling payment intent failure:", err);
      }
      break;
    }

    default:
      console.log(`ℹ️ Unhandled event type: ${event.type}`);
  }

  return res.status(200).send({ received: true });
};

export const stripeCustomerPortal = async (req, res) => {
  try {
    // Retrieve the Stripe Customer ID for the user
    const user = await User.findById(req.user.id);

    if (!user || !user.stripeCustomerId) {
      return res.status(400).json({ error: "Stripe customer not found" });
    }

    const invoices = await stripe.invoices.list({
      customer: user.stripeCustomerId,
      limit: 5,
    });
    console.log(invoices);
    const session = await stripe.billingPortal.sessions.create({
      customer: user.stripeCustomerId,
      return_url: "https://testfe.purifyx.ai/setting/billing", // Where to send after done
    });

    res.json({ url: session.url });
  } catch (error) {
    console.error("Error creating Stripe portal session:", error);
    res.status(500).json({ error: "Internal server error" });
  }
};

export const getBillingHistory = async (req, res) => {
  const userId = req.user.id;
  const userExist = await BillingHistory.findOne({ userId: userId });
  if (!userExist) {
    return appError(
      res,
      404,
      false,
      "no transaction history found for this user",
      false
    );
  }
  const detailedHistory = await BillingHistory.find({ userId: userId });
  appError(res, 200, true, "detail history", detailedHistory);
};


export const setupIntent = async (req, res) => {
  try {
    const user = req.user;

    if (!user.stripeCustomerId) {
      return res.status(400).json({
        success: false,
        message: "No Stripe customer found for this user"
      });
    }

    // Create a SetupIntent
    const setupIntent = await stripe.setupIntents.create({
      customer: user.stripeCustomerId,
      payment_method_types: ['card'],
      usage: 'on_session', // For immediate use
      metadata: {
        userId: user._id.toString()
      }
    });

    res.json({
      success: true,
      clientSecret: setupIntent.client_secret
    });
  } catch (error) {
    console.error('Error creating setup intent:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to create setup intent'
    });
  }
};



export const getPaymentMethods = async (req, res) => {
  try {
    const user = req.user;

    if (!user.stripeCustomerId) {
      return res.json({
        success: true,
        data: []
      });
    }

    // Get payment methods from Stripe
    const paymentMethods = await stripe.paymentMethods.list({
      customer: user.stripeCustomerId,
      type: 'card'
    });

    // Get saved payment methods from database
    const savedPaymentMethods = await PaymentMethod.find({ userId: user._id });

    // Create a map for quick lookup
    const savedPMMap = new Map(savedPaymentMethods.map(pm => [pm.paymentMethodId, pm]));

    // Combine data
    const combinedData = paymentMethods.data.map(pm => ({
      id: pm.id,
      brand: pm.card.brand,
      last4: pm.card.last4,
      expMonth: pm.card.exp_month,
      expYear: pm.card.exp_year,
      isDefault: savedPMMap.get(pm.id)?.isDefault || false,
      createdAt: new Date(pm.created * 1000)
    }));

    res.json({
      success: true,
      data: combinedData
    });
  } catch (error) {
    console.error('Error fetching payment methods:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch payment methods'
    });
  }
};



export const setDefaultPaymentMethod = async (req, res) => {
  try {
    const user = req.user;
    const { id: paymentMethodId } = req.params;

    if (!user.stripeCustomerId) {
      return res.status(400).json({
        success: false,
        message: "No Stripe customer found"
      });
    }

    // Update in Stripe
    await stripe.customers.update(user.stripeCustomerId, {
      invoice_settings: {
        default_payment_method: paymentMethodId
      }
    });

    // Update in database
    await PaymentMethod.setAsDefault(paymentMethodId, user._id);

    res.json({
      success: true,
      message: 'Default payment method updated'
    });
  } catch (error) {
    console.error('Error setting default payment method:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to set default payment method'
    });
  }
};



export const deletePaymentMethod = async (req, res) => {
  try {
    const user = req.user;
    const { id: paymentMethodId } = req.params;

    if (!user.stripeCustomerId) {
      return res.status(400).json({
        success: false,
        message: "No Stripe customer found"
      });
    }

    // Detach from Stripe
    await stripe.paymentMethods.detach(paymentMethodId);

    // Remove from database (webhook will handle this too)
    await PaymentMethod.findOneAndDelete({
      paymentMethodId,
      userId: user._id
    });

    res.json({
      success: true,
      message: 'Payment method removed'
    });
  } catch (error) {
    console.error('Error removing payment method:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to remove payment method'
    });
  }
};