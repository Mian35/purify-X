const Member = require("../models/Member.js");
const Members = require("../models/Member.js");
const User = require("../models/User.js");
const List = require("../models/List.js");
const appError = require("../utils/appError.js");
const transporter = require("../utils/mailer.js");
const jwt = require("jsonwebtoken");
const cron = require('node-cron');
const ViewLeads = require("../models/ViewLeads.js");
const InviteUser = require('../templates/AcceptInvitation.js');
const Teams = require("../models/Teams.js");
const logException = require("../utils/logException.js");

const sendVerificationEmail = (email, user,inviterEmail, token) => {
    const mailOptions = {
      from: 'no-reply@purifyx.ai', // Replace with your email
      to: email,
      subject: "Invitation to join purify X",
      html: `
   <!DOCTYPE html>
<html>
  <head>
    <title>Workspace Invitation</title>
  </head>
  <body
    style="
      font-family: Arial, sans-serif;
      background-color: #f9fafb;
      padding: 20px 0px;
      margin: 0;
    "
  >
    <!-- Email Container -->
    <div
      style="
        max-width: 600px;
        margin: 20px auto;
        background: white;
        padding: 40px 20px;
        border-radius: 8px;
        box-shadow: 0 0 10px rgba(0, 0, 0, 0.1);
        text-align: center;
      "
    >
      <!-- Logo -->
     <div
        style="
        display: flex;
        align-items: center;
        justify-content: center;
        padding-bottom: 30px;
        " 
      >
      <img 
        src="https://app.purifyx.ai/Logo.svg" 
        alt="PurifyX Logo" 
        width="131" 
        height="37" 
        style="display: block;"
      />
</div>

      <!-- Main Content -->
      <h2
        style="
          color: #333;
          font-size: 32px;
          font-weight: 500;
          margin: 0 0 30px 0;
          font-family: Arial, sans-serif;
        "
      >
        You're invited to join Purifyx!
      </h2>

      <p
        style="
          font-size: 16px;
          color: #666;
          margin: 0 0 30px 0;
          font-weight: 400px;
          font-family: Arial, sans-serif;
          line-height: 1.6;
        "
      >
        ${user} 
        (<a 
          href="mailto:${inviterEmail}" 
          style="color: #3A27C9; text-decoration: none;"
        >${inviterEmail}</a>) 
        invited you to join<br>
        Workspace
      </p>

      <!-- Action Buttons -->
      <div style="margin: 30px 0 10px 0;">
        <a
          href="${`${process.env.CLIENT_URL}/invite?token=${token}`}"
          style="
            display: inline-block;
            background-color: #3A27C9;
            color: white;
            padding: 12px 40px;
            text-decoration: none;
            font-size: 14px;
            border-radius: 6px;
            font-weight: 500;
            margin-bottom: 15px;
            font-family: Arial, sans-serif;
            width: 100%;
            max-width: 300px;
          "
        >
          Accept Invitation
        </a>
      </div>

      <div style="margin: 0px 0;">
        <a
        
          style="
            color: #666;
            text-decoration: none;
            font-size: 14px;
            font-family: Arial, sans-serif;
          "
        >
          Reject Invitation
        </a>
      </div>

      <!-- Terms Notice -->
      <p
        style="
          font-size: 12px;
          color: #999;
          line-height: 1.6;
          margin: 40px 0 0 0;
          font-family: Arial, sans-serif;
        "
      >
        Please note that by completing your sign-up you are agreeing to our
        <a
          href="#"
          style="color: #333; text-decoration: underline;"
        >
          Terms of Service
        </a>
        and
        <a
          href="#"
          style="color: #333; text-decoration: underline;"
        >
          Privacy Policy
        </a>
      </p>
      <p 
      style="
          font-size: 12px;
          color: #666;
          line-height: 1.6;
          margin: 10px 0 0 0;
          font-family: Arial, sans-serif;
        "
      >@ 2025 PurifyX</p>
    </div>
  </body>
</html>
    `,
    };
    return transporter.sendMail(mailOptions);
  };

  const sendUpdateRoleEmail = (email ,name,previousRole, role) => {
    const mailOptions = {
      from: 'no-reply@purifyx.ai', // Replace with your email
      to: email,
      subject: "Your Role is Updated!",
      html: `
    <!DOCTYPE html>
     <html>
  <head>
    <title>Role Update Notification</title>
  </head>
  <body
    style="
      font-family: Arial, sans-serif;
      background-color: #f3f4f6;
      padding: 20px 0px;
      margin: 0;
    "
  >
    <!-- Email Container -->
    <div
      style="
        max-width: 600px;
        margin: 20px auto;
        background: white;
        padding: 40px 20px;
        border-radius: 8px;
        box-shadow: 0 0 10px rgba(0, 0, 0, 0.1);
        text-align: center;
      "
    >
      <!-- Logo -->
      <div
        style="
        display: flex;
        align-items: center;
        justify-content: center;
        padding-bottom: 30px;
        " 
      >
      <img 
        src="https://app.purifyx.ai/Logo.svg" 
        alt="PurifyX Logo" 
        width="131" 
        height="37" 
        style="display: block;"
      />
</div>

      <!-- Main Content -->
      <h2
        style="
          color: #333;
          font-size: 32px;
          font-weight: 600;
          margin: 0 0 30px 0;
          font-family: Arial, sans-serif;
        "
      >
        Role Update Notification
      </h2>

      <p
        style="
          font-size: 18px;
          font-weight: 500;
          color: #666;
          margin: 0 0 10px 0;
          font-family: Arial, sans-serif;
        "
      >
        Dear ${name},
      </p>

      <p
        style="
          font-size: 16px;
          font-weight: 400;
          color: #666;
          margin: 0 0 30px 0;
          font-family: Arial, sans-serif;
          line-height: 1.6;
        "
      >
        We're writing to inform you of an update to your role.
      </p>

      <!-- Role Transition Box -->
      <div
        style="
          background-color: #f9fafb;
          border: 1px solid #e5e7eb;
          border-radius: 8px;
          padding: 20px;
          margin: 30px 0;
          display: inline-block;
          min-width: 300px;
        "
      >
        <h3
          style="
            color: #374151;
            font-size: 16px;
            font-weight 400;
            margin: 0 0 15px 0;
            font-family: Arial, sans-serif;
          "
        >
          Role Transition
        </h3>
        
        <div
          style="
            display: flex;
            align-items: center;
            justify-content: center;
            gap: 15px;
          "
        >
          <!-- Previous Role -->
          <div style="text-align: center;">
            <div
              style="
                background-color: white;
                color: #374151;
                font-size: 12px;
                font-weight: 500;
                padding: 4px 8px;
                border-radius: 40px;
                border: 1px solid #e5e7eb;
                margin-bottom: 8px;
                font-family: Arial, sans-serif;
              "
            >
              Previous Role
            </div>
            <div
              style="
                color: #374151;
                font-size: 14px;
                font-weight: 500;
                font-family: Arial, sans-serif;
              "
            >
              ${previousRole}
            </div>
          </div>

          <!-- Arrow -->
          <div
            style="
              color: #3A27C9;
              font-size: 24px;
              font-weight: bold;
            "
          >
            →
          </div>

          <!-- New Role -->
          <div style="text-align: center;">
            <div
              style="
                background-color: #3A27C9;
                color: white;
                font-size: 12px;
                font-weight: 500;
                padding: 4px 8px;
                border-radius: 40px;
                margin-bottom: 8px;
                font-family: Arial, sans-serif;
              "
            >
              Previous Role
            </div>
            <div
              style="
                color: #374151;
                font-size: 14px;
                font-weight: 500;
                font-family: Arial, sans-serif;
              "
            >
              ${role}
            </div>
          </div>
        </div>
      </div>

      <!-- Terms Notice -->
      <p
        style="
          font-size: 12px;
          color: #999;
          line-height: 1.6;
          margin: 40px 0 20px 0;
          font-family: Arial, sans-serif;
        "
      >
        Please note that by completing your sign-up you are agreeing to our
        <a
          href="#"
          style="color: #333; text-decoration: underline;"
        >
          Terms of Service
        </a>
        and
        <a
          href="#"
          style="color: #333; text-decoration: underline;"
        >
          Privacy Policy
        </a>
      </p>

      <!-- Footer -->
      <p
        style="
          font-size: 12px;
          color: #666;
          text-align: center;
          margin: 0;
          font-family: Arial, sans-serif;
        "
      >
        © 2025 PurifyX
      </p>
    </div>
  </body>
</html>
    `,
    };
    return transporter.sendMail(mailOptions);
  };

  cron.schedule('*/10 * * * *', async () => {
  try {
    const tenMinutesAgo = new Date(Date.now() - 10 * 60 * 1000);

    const result = await Members.updateMany(
      {
        changed: true,
        roleChangedAt: { $lte: tenMinutesAgo }
      },
      {
        changed: false,
        roleChangedAt: null
      }
    );

    console.log(`Reset 'changed' flag for ${result.modifiedCount} members.`);
  } catch (err) {
    console.error('Cron job error:', err.message);
  }
});
// Assumes: Members, User models; appError helper; transporter OR sendVerificationEmail available

const inviteMembers = async (req, res) => {
  try {
    const { email, role } = req.body;

    if (!email || !role) {
      return appError(res, 400, false, "please provide invite email and user role");
    }

    const allowedRoles = ["member", "manager"];
    if (!allowedRoles.includes(role)) {
      return appError(res, 400, false, "invalid role");
    }

    if (req.user.email === email) {
      return appError(res, 400, false, "cannot invite yourself");
    }

    // Map who is admin/manager for this invite
    let adminId = null;
    let managerId = null;

    if (role === "member") {
      if (req.user.role === "admin") {
        // Admin -> Member (no manager)
        adminId = req.user.id;
        managerId = null;
      } else if (req.user.role === "manager") {
        // Manager -> Member
        adminId = req.user.adminId;
        managerId = req.user.id;
      } else {
        return appError(res, 403, false, "only admins/managers can invite members");
      }
    } else if (role === "manager") {
      // Admin -> Manager
      if (req.user.role !== "admin") {
        return appError(res, 403, false, "only admins can invite managers");
      }
      adminId = req.user.id;
      managerId = null;
    }

    // Prevent duplicate pending invite (scoped by email + adminId + managerId|null)
    const pendingInvite = await Members.findOne({
      email,
      adminId,
      managerId: managerId ?? null,
      accepted: { $in: [null, "pending"] },
    });

    if (pendingInvite) {
      return appError(res, 400, false, "member already invited in this workspace");
    }

    // Create exactly one invite row
    const invitedMember = await Members.create({
      name: "no name",
      email,
      role,
      adminId,
      managerId,          // null for admin->member or admin->manager
      accepted: "pending" // explicit status
    });

    // Existing account?
    const userAlreadyExist = await User.findOne({ email });

    // Build JWT payload (NO 'member' id in token)
    const basePayload = {
      email,
      role,
      credits: req.user.credits,
      plan: req.user.planName,
      admin: adminId,
      ...(managerId ? { manager: managerId } : {}),
      ...(userAlreadyExist ? { oldId: userAlreadyExist.id } : {}),
    };

    const token = jwt.sign(basePayload, process.env.JWT_SECRET, { expiresIn: "15m" });

    if (userAlreadyExist) {
      // Existing user mail (await send)
      const mailOptions = {
        from: "no-reply@purifyx.ai",
        to: email,
        subject: "Invitation to join PurifyX",
        html: `
          <p>${req.user.name} (${req.user.email}) invited you to join PurifyX.</p>
          <div style="background:#fffbeb;border:1px solid #fbbf24;border-radius:6px;padding:10px;margin:10px 0;">
            <small><strong>Note:</strong> Your account already exists. Accepting will replace your current account.</small>
          </div>
          <p><a href="${process.env.CLIENT_URL}/invite?token=${token}">Accept Invitation</a></p>
          <p><a href="${process.env.CLIENT_URL}/reject-invite?email=${encodeURIComponent(email)}&adminId=${encodeURIComponent(adminId)}&managerId=${encodeURIComponent(managerId ?? '')}">Reject Invitation</a></p>
        `,
      };

      await transporter.sendMail(mailOptions);

      return res.status(200).json({
        status: true,
        message: "user invited successfully",
        data: { token, id: invitedMember.id },
      });
    }

    // New user flow
    const ok = await sendVerificationEmail(email, req.user.name, req.user.email, token);
    if (!ok) {
      return appError(res, 400, false, "error sending invitation email");
    }

    return res.status(201).json({
      status: true,
      message: "user invited successfully",
      data: { id: invitedMember.id },
    });
  } catch (err) {
    await logException({
         url: req.originalUrl,
         request: req.body,
         func: "invite new users",   // hardcoded function name/message
         clientEmail: req.user.email || "",
         adminId:req.user?.role === "admin"
      ? req.user?.id
      : req.user?.adminId,
         plan: req.user.planName,
         error: err,
       })
    console.error(err);
    return appError(res, 500, false, "internal server error");
  }
};






const getMembers = async (req, res) => {
  try {
    const role = req.user.role;
    const loginUserId = String(req.user._id);

    // --------- Build team filter by role ---------
    let teamFilter = null;
    let adminScopeId = null;

    if (role === "admin") {
      adminScopeId = loginUserId;
      teamFilter = { adminId: adminScopeId };
    } else if (role === "manager") {
      adminScopeId = req.user.adminId;
      if (!adminScopeId) {
        return appError(res, 403, false, "manager is missing admin scope", null);
      }
      teamFilter = { adminId: adminScopeId, managerId: loginUserId };
    } else {
      return appError(res, 403, false, "unsupported role", null);
    }

    // ===== ADDED: pull members with no team for this admin scope =====
    // If you ever want to restrict managers to only their own unassigned,
    // add: ...(role === "manager" ? { managerId: loginUserId } : {})
    const memberProjection = {
      _id: 1, name: 1, email: 1, role: 1, profileImage: 1,
      adminId: 1, managerId: 1, teamIds: 1, isInvited: 1, accepted: 1, createdAt: 1
    };

    const withoutTeamMembers = await Members.find(
      {
        adminId: adminScopeId,
        $or: [
          { teamIds: { $exists: false } },
          { teamIds: { $size: 0 } }
        ]
      },
      memberProjection
    ).lean();

    const withoutTeam = {
      count: withoutTeamMembers.length,
      members: withoutTeamMembers
    };
    // ===== END ADDED =====

    // --------- Pull teams (Teams-first) ---------
    const teamProjection = { _id: 1, name: 1, adminId: 1, managerId: 1, members: 1, createdAt: 1 };
    const teams = await Teams.find(teamFilter, teamProjection).lean();

    if (!teams.length) {
      if (role === "admin") {
        return res.status(200).json({
          success: true,
          mode: "admin",
          adminId: adminScopeId,
          managerCount: 0,
          managers: [],
          // ===== ADDED =====
          withoutTeam
          // ===== END ADDED =====
        });
      }
      // manager
      return res.status(200).json({
        success: true,
        mode: "manager",
        adminId: adminScopeId,
        managerId: loginUserId,
        teamCount: 0,
        manager: null,
        teams: [],
        // ===== ADDED =====
        withoutTeam
        // ===== END ADDED =====
      });
    }

    // --------- Collect all userIds to hydrate from Users ---------
    const idSet = new Set();
    const managerIdSet = new Set();
    for (const t of teams) {
      if (t.managerId) {
        managerIdSet.add(String(t.managerId));
        idSet.add(String(t.managerId));
      }
      for (const mId of (t.members || [])) idSet.add(String(mId));
    }

    // --------- Load users once ---------
    const userProjection = { _id: 1, name: 1, email: 1, role: 1 };
    const users = await User.find({ _id: { $in: [...idSet] } }, userProjection).lean();
    const userMap = new Map(users.map(u => [String(u._id), u]));

    const mapTeamMembers = (team) =>
      (team.members || [])
        .map(uid => userMap.get(String(uid)))
        .filter(Boolean);

    // =========================
    // ADMIN: managers -> teams -> members
    // =========================
    if (role === "admin") {
      const teamsByManager = new Map();
      for (const t of teams) {
        const key = String(t.managerId || "");
        if (!teamsByManager.has(key)) teamsByManager.set(key, []);
        teamsByManager.get(key).push(t);
      }

      const managers = [];
      for (const [mgrIdStr, mgrTeams] of teamsByManager.entries()) {
        const managerUser = mgrIdStr ? (userMap.get(mgrIdStr) || null) : null;

        const teamsBlock = mgrTeams.map(t => {
          const members = mapTeamMembers(t);
          return {
            _id: t._id,
            name: t.name,
            members,
            membersCount: members.length,
            createdAt: t.createdAt
          };
        });

        managers.push({
          manager: managerUser,
          teamCount: teamsBlock.length,
          teams: teamsBlock
        });
      }

      managers.sort((a, b) => {
        const an = (a.manager?.name || "").toLowerCase();
        const bn = (b.manager?.name || "").toLowerCase();
        if (an < bn) return -1; if (an > bn) return 1;
        const ae = (a.manager?.email || "").toLowerCase();
        const be = (b.manager?.email || "").toLowerCase();
        if (ae < be) return -1; if (ae > be) return 1;
        return 0;
      });

      return res.status(200).json({
        success: true,
        mode: "admin",
        adminId: adminScopeId,
        managerCount: managers.length,
        managers,
        // ===== ADDED =====
        withoutTeam
        // ===== END ADDED =====
      });
    }

    // =========================
    // MANAGER: this manager -> teams -> members
    // =========================
    if (role === "manager") {
      const managerUser = userMap.get(String(loginUserId)) || null; // self

      const teamsBlock = teams.map(t => {
        const members = mapTeamMembers(t);
        return {
          _id: t._id,
          name: t.name,
          members,
          membersCount: members.length,
          createdAt: t.createdAt
        };
      });

      return res.status(200).json({
        success: true,
        mode: "manager",
        adminId: adminScopeId,
        managerId: loginUserId,
        teamCount: teamsBlock.length,
        manager: managerUser,
        teams: teamsBlock,
        // ===== ADDED =====
        withoutTeam
        // ===== END ADDED =====
      });
    }

    return appError(res, 403, false, "unsupported role", null);
  } catch (error) {
    await logException({
         url: req.originalUrl,
         request: req.body,
         func: "get invited members",   // hardcoded function name/message
         clientEmail: req.user.email || "",
         adminId:req.user?.role === "admin"
      ? req.user?.id
      : req.user?.adminId,
         plan: req.user.planName,
         error: error,
       })
    console.error("getMembers (Teams+Users) error:", error);
    return appError(res, 500, false, "Internal server error", error);
  }
};








const getAcceptedMembers = async (req, res) => {
  try {
    const role = req.user.role;
    const loginUserId = String(req.user._id);

    // Optional: include team objects for each member (via ?includeTeams=true or =1)
    const includeTeams =
      String(req.query.includeTeams || "").toLowerCase() === "true" ||
      String(req.query.includeTeams || "") === "1";

    // Projections
    const teamProjection = {
      _id: 1, name: 1, adminId: 1, managerId: 1, members: 1, createdAt: 1
    };
    const userProjection = {
      _id: 1, name: 1, email: 1, role: 1, isVerified: 1, adminId: 1
    };

    // Resolve admin scope + team filter
    let adminRootId;
    let teamFilter;

    if (role === "admin") {
      adminRootId = loginUserId;
      teamFilter = { adminId: adminRootId };
    } else if (role === "manager") {
      adminRootId = req.user.adminId;
      if (!adminRootId) return appError(res, 403, false, "manager is missing admin scope", null);
      teamFilter = { adminId: adminRootId, managerId: loginUserId };
    } else {
      return appError(res, 403, false, "unsupported role", null);
    }

    // 1) Get teams in scope
    const teams = await Teams.find(teamFilter, teamProjection).lean();

    // helper: stable sort by name then email
    const sortByNameEmail = (arr) =>
      arr.sort((a, b) => {
        const an = (a.name || "").toLowerCase(), bn = (b.name || "").toLowerCase();
        if (an < bn) return -1; if (an > bn) return 1;
        const ae = (a.email || "").toLowerCase(), be = (b.email || "").toLowerCase();
        if (ae < be) return -1; if (ae > be) return 1;
        return 0;
      });

    // ======================
    // ADMIN RESPONSE (no top-level "members")
    // ======================
    if (role === "admin") {
      const [verifiedManagers, verifiedMembers] = await Promise.all([
        User.find({ adminId: adminRootId, role: "manager", isVerified: true }, userProjection).lean(),
        User.find({ adminId: adminRootId, role: "member",  isVerified: true }, userProjection).lean()
      ]);
      sortByNameEmail(verifiedManagers);
      sortByNameEmail(verifiedMembers);

      return res.status(200).json({
        success: true,
        mode: "admin",
        adminId: adminRootId,
        teamCount: teams.length,
        // 🚫 no "members" / "memberCount" at top level for admin
        verifiedManagersCount: verifiedManagers.length,
        verifiedManagers,
        verifiedMembersCount: verifiedMembers.length,
        verifiedMembers
      });
    }

    // ======================
    // MANAGER RESPONSE (only verified members under this manager across all their teams)
    // ======================

    if (!teams.length) {
      return res.status(200).json({
        success: true,
        mode: "manager",
        adminId: adminRootId,
        managerId: loginUserId,
        teamCount: 0,
        memberCount: 0,
        members: []
      });
    }

    // Collect unique member ids from teams.members
    const memberIdSet = new Set();
    for (const t of teams) {
      const ids = Array.isArray(t.members) ? t.members : [];
      for (const id of ids) memberIdSet.add(String(id));
    }
    const memberIds = [...memberIdSet];

    // Load verified members only
    let members = [];
    if (memberIds.length) {
      const users = await User.find(
        {
          _id: { $in: memberIds },
          role: "member",
          isVerified: true
        },
        userProjection
      ).lean();

      if (includeTeams) {
        const userTeamsMap = new Map(); // userIdStr -> [{_id, name}]
        for (const t of teams) {
          const tids = Array.isArray(t.members) ? t.members : [];
          for (const uid of tids) {
            const key = String(uid);
            if (!userTeamsMap.has(key)) userTeamsMap.set(key, []);
            userTeamsMap.get(key).push({ _id: t._id, name: t.name });
          }
        }
        members = users.map(u => ({ ...u, teams: userTeamsMap.get(String(u._id)) || [] }));
      } else {
        members = users;
      }
      sortByNameEmail(members);
    }

    return res.status(200).json({
      success: true,
      mode: "manager",
      adminId: adminRootId,
      managerId: loginUserId,
      teamCount: teams.length,
      memberCount: members.length,
      members
    });

  } catch (err) {
    await logException({
             url: req.originalUrl,
             request: req.body,
             func: "get verified members",   // hardcoded function name/message
             clientEmail: req.user.email || "",
             adminId:req.user?.role === "admin"
          ? req.user?.id
          : req.user?.adminId,
             plan: req.user.planName,
             error: err,
           })
    console.error("getAcceptedMembers error:", err);
    return appError(res, 500, false, "Internal server error", err);
  }
};








const rejectInvitedUser = async (req, res) => {
  try {
    const {email, adminId} = req.query;
  
  if(!email){
    return appError(res,400, false, "User email not found in query",null)
  };
 await Member.findOneAndUpdate(
  { email:email,adminId: adminId },
  { accepted: 'rejected' },
  { new: true } // optional: returns the updated document
);
res.send({message:"initation rejected!"})
  } catch (error) {
    console.log(error)
    await logException({
         url: req.originalUrl,
         request: req.body,
         func: "invitation rejection",   // hardcoded function name/message
         clientEmail: req.user.email || "",
         adminId:req.user?.role === "admin"
      ? req.user?.id
      : req.user?.adminId,
         plan: req.user.planName,
         error: error,
       })
    return appError(res, 500, false, "Internal server error", err);
  }
}





const deleteMember = async (req, res) => {
  try {
    const { id } = req.params;
    if (!id) {
      return appError(res, 400, false, "Member ID is required", null);
    }

    const checkMember = await Member.findById(id);
    if (!checkMember) {
      return appError(res, 404, false, "Member not found", null);
    }

    // If status is 'pending' or 'rejected' => delete only from Member
    if (checkMember.accepted === 'pending' || checkMember.accepted === 'rejected') {
      const deletedMember = await Member.findByIdAndDelete(id);
      return res.status(200).json({
        success: true,
        message: `Member with status '${checkMember.accepted}' deleted successfully`,
        deletedMember,
      });
    }

    // If status is 'accepted' => delete from Member and User (and optionally lists)
    if (checkMember.accepted === 'accepted') {
      const deletedMember = await Member.findByIdAndDelete(id);
      if (!deletedMember) {
        return appError(res, 404, false, "Member not found", null);
      }

      const user = await User.findOne({ email: deletedMember.email });
      if (user) {
        await User.findByIdAndDelete(user._id);

        // OPTIONAL: delete all lists belonging to this user
        // await List.deleteMany({ userId: user._id });
      }

      return res.status(200).json({
        success: true,
        message: "Accepted member and related user deleted successfully",
        deletedMember,
        deletedUserEmail: deletedMember.email,
      });
    }

    // If accepted is an unexpected value
    return appError(res, 400, false, "Invalid member status", null);
  } catch (error) {
    await logException({
             url: req.originalUrl,
             request: req.body,
             func: "delete member",   // hardcoded function name/message
             clientEmail: req.user.email || "",
             adminId:req.user?.role === "admin"
          ? req.user?.id
          : req.user?.adminId,
             plan: req.user.planName,
             error: error,
           })
    console.error(error);
    return appError(res, 500, false, "Internal server error", error.message);
  }
};



const updateMemberRole = async (req, res) => {
  try {
    const { email, role } = req.body;

    if (!email || !role) {
      return appError(res, 400, false, "Please provide email and role", null);
    }

    const findMember = await Members.findOne({ email });
    if (findMember.changed === true) {
      const tenMinutes = 10 * 60 * 1000;
      const now = Date.now();
      const changedTime = new Date(findMember.roleChangedAt).getTime();

      if (now - changedTime < tenMinutes) {
        return appError(res, 400, false, "Please wait at least 10 minutes before changing the role again", null);
      }
    }

    const user = await User.findOneAndUpdate(
      { email },
      { role },
      { new: true }
    );

    if (!user) {
      return appError(res, 400, false, "User not found", null);
    }

    const member = await Members.findOneAndUpdate(
      { email },
      {
        role,
        changed: true,
        roleChangedAt: new Date()
      },
      { new: true }
    );

    if (!member) {
      return appError(res, 400, false, "Member not found", null);
    }

    sendUpdateRoleEmail(member.email, user.name,user.role, member.role);

    return res.status(200).json({
      success: true,
      message: "Role updated successfully",
      data: member
    });

  } catch (error) {
    await logException({
             url: req.originalUrl,
             request: req.body,
             func: "change member role",   // hardcoded function name/message
             clientEmail: req.user.email || "",
             adminId:req.user?.role === "admin"
          ? req.user?.id
          : req.user?.adminId,
             plan: req.user.planName,
             error: error,
           })
    return appError(res, 500, false, "Internal server error", error.message);
  }
};


module.exports = {inviteMembers, getMembers, getAcceptedMembers, deleteMember, updateMemberRole, rejectInvitedUser}