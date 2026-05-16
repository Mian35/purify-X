const express = require("express");
const mongoose = require("mongoose");
const dotenv = require("dotenv");
const morgan = require("morgan");
const routes = require("./routes");
const cors = require("cors");
const passport = require("passport");
const globalErrorHandler = require("./controllers/errorController");
const session = require("express-session");
const cookieParser = require("cookie-parser")
const {handleStripeWebhook} = require('./controllers/billingController');
const appInsights = require("applicationinsights");

dotenv.config();
const app = express();
app.post("/api/webhook", express.raw({ type: "application/json" }), handleStripeWebhook);
app.use(express.json());
app.use(morgan("dev"));
app.use(cookieParser())
app.use(
    cors({
        origin: [
            "https://app.purifyx.ai",
            "http://localhost:3000",
            "https://apptest.purifyx.ai",
            "https://testfe.purifyx.ai"
            
        ],
        credentials: true,
    })
);
app.use(
    session({
      secret: "thisismysecret",
      resave: false, // :white_check_mark: Prevents unnecessary session saves
      saveUninitialized: true, // :white_check_mark: Prevents empty sessions from being stored
      cookie: { secure: true },
    })
  );
//   const connectionString = "InstrumentationKey=YOUR_INSTRUMENTATION_KEY";
//   appInsights.setup(connectionString)
//     .setAutoDependencyCorrelation(true)
//     .setAutoCollectRequests(true)
//     .setAutoCollectPerformance(true)
//     .setAutoCollectExceptions(true)
//     .setAutoCollectDependencies(true)
//     .setAutoCollectConsole(true)
//     .setUseDiskRetryCaching(true)
//     .start();
//     const telemetryClient = appInsights.defaultClient;
//     app.use((req, res, next) => {
//         const start = Date.now();
        
//         res.on("finish", () => {
//             const duration = Date.now() - start;
            
//             telemetryClient.trackRequest({
//                 name: `${req.method} ${req.url}`,
//                 url: req.url,
//                 duration: duration,
//                 resultCode: res.statusCode,
//                 success: res.statusCode < 400
//             });
//         });
    
//         next();
//     });
    // app.get("/", (req, res) => {
    //     telemetryClient.trackEvent({ name: "HomePageVisited" });
    //     res.send("Hello, Application Insights!");
    // });
    
    // app.get("/error", (req, res) => {
    //     try {
    //         throw new Error("Sample error for tracking");
    //     } catch (error) {
    //         telemetryClient.trackException({ exception: error });
    //         res.status(500).send("Something went wrong!");
    //     }
    // });
    app.get('/',(req,res) => {
        res.send("Hello from purify server!")
    })

app.use("/api/v1", routes);

mongoose.connect(process.env.MONGO_URI).then(console.log("database connected"));

let port = process.env.PORT || 3000;

app.listen(port, "0.0.0.0", () => {
    console.log(`server is listening on port ${port}`);
});
// if (process.env.NODE_ENV === "production") {
//     app.use(globalErrorHandler);
// }
