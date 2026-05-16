const EnrichmentHistory = require("../models/EnrichmentHistory");
const List = require("../models/List");
const Member = require("../models/Member");
const Teams = require("../models/Teams");
const User = require("../models/User");
const appError = require("../utils/appError");
const mongoose = require("mongoose")
const { Types } = require("mongoose");
const logException = require("../utils/logException.js");
const logActivity = require("../utils/logActivity.js");
const ActivityLogs = require("../models/ActivityLogs.js");

const createTeam = async (req, res) => {
    try {
      const {name} = req.body;
    if(!name){
        return appError(res, 400, false,  "please provide team name", null)
    }
    if (req.user.role !== 'admin'){
         return appError(res, 400, false, "only admin can create a team", null)
    }
    const teamAlreadyExist = await Teams.findOne({name: name, adminId: req.user.id});
    if(teamAlreadyExist){
        return appError(res, 400, false, "A team with this name already exist for this admin", null)
    }
    const createdTeam = await Teams.create({
        name: name,
        adminId: req.user.id
    })
    res.status(200).json({
        message:"team creted!",
        createdTeam
    })
    } catch (error) {
      console.log(error)
      await logException({
         url: req.originalUrl,
         request: req.body,
         func: "create new team",   // hardcoded function name/message
         clientEmail: req.user.email || "",
         adminId:req.user?.role === "admin"
      ? req.user?.id
      : req.user?.adminId,
         plan: req.user.planName,
         error: error,
       })
      return appError(res, 500, false, "Internal server error", error);
    }
};



// Models assumed:
// const Teams = require("../models/Teams");
// const User  = require("../models/User");   // populate from here
// Helper assumed: appError(res, status, success, message, meta)

const 
getTeam = async (req, res) => {
  try {
    const role = req.user.role;
    const loginUserId = String(req.user._id);

    // what teams to load (Teams-first)
    let teamFilter = null;
    if (role === "admin") {
      teamFilter = { adminId: loginUserId };
    } else if (role === "manager") {
      const adminRootId = req.user.adminId;
      if (!adminRootId) return appError(res, 403, false, "manager is missing admin scope", null);
      teamFilter = { adminId: adminRootId, managerId: loginUserId };
    } else if (role === "member") {
      teamFilter = { members: loginUserId };
    } else {
      return appError(res, 403, false, "unsupported role", null);
    }

    // 1) Pull teams
    const teamProjection = { _id: 1, name: 1, adminId: 1, managerId: 1, members: 1, createdAt: 1 };
    const teams = await Teams.find(teamFilter, teamProjection).lean();

    if (!teams.length) {
      return res.status(200).json({
        success: true,
        mode: role,
        ...(role === "admin"   ? { adminId: loginUserId } : {}),
        ...(role === "manager" ? { adminId: req.user.adminId, managerId: loginUserId } : {}),
        ...(role === "member"  ? { memberId: loginUserId } : {}),
        teamCount: 0,
        teams: []
      });
    }

    // 2) Collect ALL userIds we need to hydrate from Users (admin, manager, members)
    const ids = new Set();
    for (const t of teams) {
      if (t.adminId)   ids.add(String(t.adminId));
      if (t.managerId) ids.add(String(t.managerId));
      for (const mId of (t.members || [])) ids.add(String(mId));
    }

    // 3) Load users once, build a map
    const userProjection = { _id: 1, name: 1, email: 1, role: 1, profileImage: 1 };
    const users = await User.find({ _id: { $in: [...ids] } }, userProjection).lean();
    const userMap = new Map(users.map(u => [String(u._id), u]));

    // 4) Build response: populate admin, manager, members from Users
    const hydrated = teams.map(t => {
      const admin   = t.adminId   ? (userMap.get(String(t.adminId))   || null) : null;
      const manager = t.managerId ? (userMap.get(String(t.managerId)) || null) : null;
      const members = (t.members || [])
        .map(id => userMap.get(String(id)))
        .filter(Boolean);

      return {
        _id: t._id,
        name: t.name,
        admin,
        manager,
        members,
        membersCount: members.length,
        createdAt: t.createdAt
      };
    });

    return res.status(200).json({
      success: true,
      mode: role,
      ...(role === "admin"   ? { adminId: loginUserId } : {}),
      ...(role === "manager" ? { adminId: req.user.adminId, managerId: loginUserId } : {}),
      ...(role === "member"  ? { memberId: loginUserId } : {}),
      teamCount: hydrated.length,
      teams: hydrated
    });
  } catch (err) {
    console.error("getTeam error:", err);
    await logException({
         url: req.originalUrl,
         request: req.body,
         func: "get teams detail",   // hardcoded function name/message
         clientEmail: req.user.email || "",
         adminId:req.user?.role === "admin"
      ? req.user?.id
      : req.user?.adminId,
         plan: req.user.planName,
         error: err,
       })
    return appError(res, 500, false, "Internal server error", err);
  }
};




// PUT /teams/:id/assign-manager/:managerId
const assignTeamToManager = async (req, res) => {
try {
    const { id: teamId, managerId } = req.params;
  const adminId = req.user.id;

  if (!teamId)    return appError(res, 400, false, "please provide team id", null);
  if (!managerId) return appError(res, 400, false, "please provide manager id", null);

  // 1) Team must exist and belong to this admin (tenant safety)
  const team = await Teams.findOne({ _id: teamId, adminId });
  if (!team) return appError(res, 404, false, "team not found", null);

  // 2) Manager must exist under same admin & be role=manager
  const manager = await User.findOne({ _id: managerId, adminId });
  if (!manager) return appError(res, 400, false, "manager does not belong to this admin", null);
  if (manager.role !== "manager")
    return appError(res, 400, false, "the role must be manager", null);

  // 3) (Optional) Ensure this manager isn't already assigned to a different team
  // (left as-is)

  // 4) Assign manager to this team (idempotent if already set)
  await Teams.updateOne(
    { _id: teamId, adminId },
    { $set: { managerId } }
  );

  // ===== CHANGED: mirror in Members collection like we do for members =====
  // - Upsert the manager record in Members
  // - Add teamId to teamIds[] without duplicates
  // - Keep existing fields intact (no overwrite)
  await Member.updateOne(
    { adminId, email: manager.email }, // or { adminId, userId: managerId } if you store it
    {
      $setOnInsert: {
        // seed minimal fields on first creation
        name: manager.name || "no name",
        email: manager.email,
        role: "manager",
        adminId,
        managerId // snapshot self as manager
      },
      $addToSet: { teamIds: teamId }
    },
    { upsert: true }
  );
  // ===== END CHANGE =====

  // 5) Attach teamId to manager's existing assets WITHOUT a teamId
  const normalize = (s) => String(s || "").trim().toLowerCase();

  // ---- Lists: conflict-safe bulk update (per-team name uniqueness) ----
  const existingListNames = new Set(
    (await List.find({ adminId, teamId }, { name: 1 })).map(d => normalize(d.name))
  );

  const managerLists = await List.find(
    { adminId, createdBy: managerId, $or: [{ teamId: null }, { teamId: { $exists: false } }] },
    { _id: 1, name: 1 }
  );

  const listToUpdateIds = [];
  const listConflicts = [];
  for (const l of managerLists) {
    const nm = normalize(l.name);
    if (existingListNames.has(nm)) {
      listConflicts.push({ listId: String(l._id), name: l.name });
    } else {
      listToUpdateIds.push(l._id);
    }
  }

  let listsAttached = 0;
  if (listToUpdateIds.length) {
    const updRes = await List.updateMany(
      {
        _id: { $in: listToUpdateIds },
        adminId,
        $or: [{ teamId: null }, { teamId: { $exists: false } }]
      },
      { $set: { teamId, managerId } }
    );
    listsAttached = updRes.modifiedCount || updRes.nModified || 0;
  }

  // ---- EnrichmentHistory: treat the SAME WAY ----
  const existingEHNames = new Set(
    (await EnrichmentHistory.find({ adminId, teamId }, { name: 1 })).map(d => normalize(d.name))
  );

  const managerEHs = await EnrichmentHistory.find(
    { adminId, userId: managerId, $or: [{ teamId: null }, { teamId: { $exists: false } }] },
    { _id: 1, name: 1 }
  );

  const ehToUpdateIds = [];
  const enrichmentConflicts = [];
  for (const e of managerEHs) {
    const nm = normalize(e.name);
    if (existingEHNames.has(nm)) {
      enrichmentConflicts.push({ historyId: String(e._id), name: e.name });
    } else {
      ehToUpdateIds.push(e._id);
    }
  }

  let historiesAttached = 0;
  if (ehToUpdateIds.length) {
    const updHist = await EnrichmentHistory.updateMany(
      {
        _id: { $in: ehToUpdateIds },
        adminId,
        $or: [{ teamId: null }, { teamId: { $exists: false } }]
      },
      { $set: { teamId, managerId } }
    );
    historiesAttached = updHist.modifiedCount || updHist.nModified || 0;
  }

  return res.status(200).json({
    success: true,
    message: "manager assigned to the team",
    data: {
      listsAttached,
      historiesAttached,
      listNameConflicts: listConflicts,
      enrichmentNameConflicts: enrichmentConflicts
    }
  });
} catch (error) {
  console.log(error)
  await logException({
         url: req.originalUrl,
         request: req.body,
         func: "assign manager to team",   // hardcoded function name/message
         clientEmail: req.user.email || "",
         adminId:req.user?.role === "admin"
      ? req.user?.id
      : req.user?.adminId,
         plan: req.user.planName,
         error: err,
       })
       return appError(res, 500, false, "Internal server error", error);
}
};



const addMembersToTeam = async (req, res) => {
try {
    const { teamId } = req.params;
  const { memberIds } = req.body || {};

  if (!teamId) return appError(res, 400, false, "please provide team id", null);
  if (!Array.isArray(memberIds) || memberIds.length === 0) {
    return appError(res, 400, false, "please provide a non-empty array of memberIds", null);
  }

  // reject duplicates in payload
  const asStrings = memberIds.map(String);
  const duplicatesInPayload = [...new Set(asStrings.filter((id, i) => asStrings.indexOf(id) !== i))];
  if (duplicatesInPayload.length) {
    return appError(res, 400, false, "duplicate memberIds in request", { duplicatesInPayload });
  }

  // tenant scope
  const adminRootId = req.user.role === "admin" ? req.user._id : req.user.adminId;
  if (!adminRootId) return appError(res, 403, false, "unable to resolve tenant scope", null);

  // load team
  const team = await Teams.findOne(
    { _id: teamId, adminId: adminRootId },
    { members: 1, managerId: 1 }
  );
  if (!team) return appError(res, 404, false, "team not found", null);

  // permission: admin or this team's manager
  if (
    req.user.role !== "admin" &&
    !(req.user.role === "manager" && String(team.managerId) === String(req.user._id))
  ) {
    return appError(res, 403, false, "only admin or this team's manager can add members", null);
  }

  // candidate users (need role + email)
  const candidates = await User.find(
    { _id: { $in: memberIds }, adminId: adminRootId },
    { _id: 1, role: 1, email: 1 }
  );

  const foundIds = new Set(candidates.map(u => String(u._id)));
  const notFound = asStrings.filter(id => !foundIds.has(id));

  const invalidRole = [];
  const validMemberIds = [];
  for (const u of candidates) {
    if (u.role !== "member") invalidRole.push(String(u._id));
    else validMemberIds.push(String(u._id));
  }

  // current members → split into alreadyInTeam / toAdd
  const existingSet = new Set((team.members || []).map(id => String(id)));
  const alreadyInTeam = validMemberIds.filter(id => existingSet.has(id));
  const toAdd = validMemberIds.filter(id => !existingSet.has(id));

  if (toAdd.length === 0 && validMemberIds.length > 0) {
    return appError(res, 409, false, "all provided members already belong to this team", {
      alreadyInTeam, invalidRole, notFound
    });
  }

  // ------- 1) Add to Teams.members (no transaction; idempotent) -------
  let addedCount = 0;
  if (toAdd.length > 0) {
    const objectIds = toAdd.map(id => (Types.ObjectId.isValid(id) ? new Types.ObjectId(id) : id));
    const upd = await Teams.updateOne(
      { _id: teamId, adminId: adminRootId },
      { $addToSet: { members: { $each: objectIds } } }
    );
    addedCount = upd.modifiedCount ? toAdd.length : 0;
  }

  // ------- 2) Back-link into Members.teamIds via Users.email -------
  // Get emails for users we attempted to add
  let membersBacklinkSummary = { attempted: 0, updatedCount: 0, notFoundEmails: [] };
  if (toAdd.length > 0) {
    const usersToLink = candidates.filter(u => toAdd.includes(String(u._id)));
    const emails = usersToLink
      .map(u => String(u.email || "").trim().toLowerCase())
      .filter(Boolean);

    membersBacklinkSummary.attempted = emails.length;

    if (emails.length) {
      const memberQuery = { email: { $in: emails } };
      // If your Members documents are tenant-scoped, also include:
      // memberQuery.adminId = adminRootId;

      // update all found members: add teamId into teamIds
      const updMembers = await Member.updateMany(
        memberQuery,
        { $addToSet: { teamIds: Types.ObjectId.isValid(teamId) ? new Types.ObjectId(teamId) : teamId } }
      );

      // figure out which emails didn't have a Members doc
      const foundMemberDocs = await Member.find(memberQuery, { email: 1 }).lean();
      const foundEmailSet = new Set(foundMemberDocs.map(m => String(m.email).toLowerCase()));
      membersBacklinkSummary.notFoundEmails = emails.filter(e => !foundEmailSet.has(e));
      membersBacklinkSummary.updatedCount = updMembers.modifiedCount || updMembers.nModified || 0;
    }
  }

  // ------- 3) (Optional) Attach teamId to member-owned assets with no teamId -------
  const assetAttachSummary = {
    listsAttached: 0,
    listNameConflicts: [],
    historiesAttached: 0,
    enrichmentNameConflicts: []
  };

  if (addedCount > 0) {
    const normalize = (s) => String(s || "").trim().toLowerCase();
    const teamObjId = Types.ObjectId.isValid(teamId) ? new Types.ObjectId(teamId) : teamId;

    // preload existing names in destination team to avoid collisions
    const existingListNames = new Set(
      (await List.find({ adminId: adminRootId, teamId }, { name: 1 })).map(d => normalize(d.name))
    );
    const existingEHNames = new Set(
      (await EnrichmentHistory.find({ adminId: adminRootId, teamId }, { name: 1 })).map(d => normalize(d.name))
    );

    const reservedListNames = new Set(existingListNames);
    const reservedEHNames = new Set(existingEHNames);

    const listIdsToUpdate = [];
    const ehIdsToUpdate = [];

    for (const memberId of toAdd) {
      // lists with no teamId
      const memberLists = await List.find(
        { adminId: adminRootId, createdBy: memberId, $or: [{ teamId: null }, { teamId: { $exists: false } }] },
        { _id: 1, name: 1 }
      );

      for (const l of memberLists) {
        const nm = normalize(l.name);
        if (reservedListNames.has(nm)) {
          assetAttachSummary.listNameConflicts.push({ listId: String(l._id), name: l.name, ownerId: memberId });
        } else {
          reservedListNames.add(nm);
          listIdsToUpdate.push(l._id);
        }
      }

      // enrichment histories with no teamId
      const memberEHs = await EnrichmentHistory.find(
        { adminId: adminRootId, userId: memberId, $or: [{ teamId: null }, { teamId: { $exists: false } }] },
        { _id: 1, name: 1 }
      );

      for (const h of memberEHs) {
        const nm = normalize(h.name);
        if (reservedEHNames.has(nm)) {
          assetAttachSummary.enrichmentNameConflicts.push({ historyId: String(h._id), name: h.name, ownerId: memberId });
        } else {
          reservedEHNames.add(nm);
          ehIdsToUpdate.push(h._id);
        }
      }
    }

    if (listIdsToUpdate.length) {
      const updLists = await List.updateMany(
        {
          _id: { $in: listIdsToUpdate },
          adminId: adminRootId,
          $or: [{ teamId: null }, { teamId: { $exists: false } }]
        },
        { $set: { teamId: teamObjId, managerId: team.managerId || null } }
      );
      assetAttachSummary.listsAttached = updLists.modifiedCount || updLists.nModified || 0;
    }

    if (ehIdsToUpdate.length) {
      const updEH = await EnrichmentHistory.updateMany(
        {
          _id: { $in: ehIdsToUpdate },
          adminId: adminRootId,
          $or: [{ teamId: null }, { teamId: { $exists: false } }]
        },
        { $set: { teamId: teamObjId, managerId: team.managerId || null } }
      );
      assetAttachSummary.historiesAttached = updEH.modifiedCount || updEH.nModified || 0;
    }
  }

  return res.status(200).json({
    success: true,
    message: "Processed member additions to team.",
    data: {
      requested: memberIds.length,
      addedCount,
      addedIds: addedCount ? toAdd : [],
      alreadyInTeam,
      invalidRole,
      notFound,
      duplicatesInPayload,
      membersBacklinkSummary,  // Members collection back-link results
      assetAttachSummary
    }
  });
} catch (error) {
  console.log(error)
  await logException({
         url: req.originalUrl,
         request: req.body,
         func: "assign member to team",   // hardcoded function name/message
         clientEmail: req.user.email || "",
         adminId:req.user?.role === "admin"
      ? req.user?.id
      : req.user?.adminId,
         plan: req.user.planName,
         error: err,
       })
       return appError(res, 500, false, "Internal server error", error);
}
};

const removeMemberFromTeam = async (req, res) => {
  try {
    const role = req.user.role;
    const loginUserId = String(req.user._id);
    const teamId = String(req.params.teamId || req.body.teamId || "").trim();

    // Normalize memberIds
    let raw = req.body.memberIds ?? req.body.memberId;
    if (!Array.isArray(raw)) raw = raw ? [raw] : [];
    const requested = [...new Set(raw.map(String).filter(Boolean))];

    if (!teamId) return appError(res, 400, false, "teamId is required", null);
    if (!requested.length) return appError(res, 400, false, "memberIds are required", null);

    // Resolve admin scope + team filter
    let adminRootId;
    let teamFilter;

    if (role === "admin") {
      adminRootId = loginUserId;
      teamFilter = { _id: teamId, adminId: adminRootId };
    } else if (role === "manager") {
      adminRootId = req.user.adminId;
      if (!adminRootId) return appError(res, 403, false, "manager is missing admin scope", null);
      teamFilter = { _id: teamId, adminId: adminRootId, managerId: loginUserId };
    } else {
      return appError(res, 403, false, "unsupported role", null);
    }

    // 1) Load the team in scope
    const team = await Teams.findOne(teamFilter, { _id: 1, name: 1, adminId: 1, managerId: 1, members: 1 }).lean();
    if (!team) return appError(res, 404, false, "team not found (or not in your scope)", null);

    // 2) Determine which requested members are actually in this team
    const teamMemberSet = new Set((team.members || []).map(id => String(id)));
    const presentIds = requested.filter(id => teamMemberSet.has(id));
    const notInTeam = requested.filter(id => !teamMemberSet.has(id));

    if (!presentIds.length) {
      return res.status(200).json({
        success: true,
        message: "No requested members are in this team; nothing to remove.",
        mode: role,
        adminId: adminRootId,
        ...(role === "manager" ? { managerId: loginUserId } : {}),
        teamId: team._id,
        teamName: team.name,
        removedCount: 0,
        removedMembers: [],
        notInTeam
      });
    }

    // Helpers for mixed string/ObjectId storage
    const toObjIds = (ids) =>
      ids.map(x => (Types.ObjectId.isValid(x) ? new Types.ObjectId(x) : null)).filter(Boolean);
    const presentIdsObj = toObjIds(presentIds);

    const teamIdObj = Types.ObjectId.isValid(String(team._id))
      ? new Types.ObjectId(String(team._id))
      : null;

    // Build $in lists that cover both string and ObjectId storage
    const pullMembersIn = [...presentIds, ...presentIdsObj];
    const pullTeamIdsIn = [String(team._id), ...(teamIdObj ? [teamIdObj] : [])];

    // 3) Remove members from Team.members (no transaction)
    await Teams.updateOne(
      { _id: team._id },
      { $pull: { members: { $in: pullMembersIn } } }
    );

    // 4) Remove teamId from Member.teamIds (scoped by same admin)
    await Member.updateMany(
      { _id: { $in: presentIds }, adminId: team.adminId },
      { $pull: { teamIds: { $in: pullTeamIdsIn } } }
    );

    // 5) Optional: re-load team for fresh count
    const updated = await Teams.findById(team._id, { _id: 1, members: 1 }).lean();

    return res.status(200).json({
      success: true,
      message: `Removed ${presentIds.length} member(s) from team.`,
      mode: role,
      adminId: adminRootId,
      ...(role === "manager" ? { managerId: loginUserId } : {}),
      teamId: team._id,
      teamName: team.name,
      removedCount: presentIds.length,
      removedMembers: presentIds,
      notInTeam,
      teamMembersCount: Array.isArray(updated?.members) ? updated.members.length : undefined
    });
  } catch (err) {
    console.error("removeMemberFromTeam error:", err);
    await logException({
         url: req.originalUrl,
         request: req.body,
         func: "remove member from team",   // hardcoded function name/message
         clientEmail: req.user.email || "",
         adminId:req.user?.role === "admin"
      ? req.user?.id
      : req.user?.adminId,
         plan: req.user.planName,
         error: err,
       })
    return appError(res, 500, false, "Internal server error", err);
  }
};



const isPosNumber = (n) => Number.isFinite(n) && n > 0;

const adminAssignCredits = async (req, res) => {
  try {
    // ── 1) Only admins ───────────────────────────────────────────────────────
    if (req.user?.role !== "admin") {
      return res.status(403).json({ success: false, message: "Only admins can assign credits." });
    }
    const adminId = String(req.user._id);

    // ── 2) Parse/validate ────────────────────────────────────────────────────
    const paramTeamId = req.params?.id;
    const {
      target,                // "manager" | "member" | "team"
      creditAmount,
      managerId,
      memberId,
      teamId: bodyTeamId
    } = req.body || {};

    const amount = Number(creditAmount);
    if (!isPosNumber(amount)) {
      return res.status(400).json({ success: false, message: "creditAmount must be a positive number." });
    }
    if (!["manager", "member", "team"].includes(target)) {
      return res.status(400).json({ success: false, message: "target must be 'manager', 'member', or 'team'." });
    }

    const teamId = bodyTeamId || paramTeamId || null;

    // ── 3) Enforce admin cap (no deduction) ──────────────────────────────────
    const admin = await User.findOne({ _id: adminId, role: "admin" }, { _id: 1, credits: 1 }).lean();
    if (!admin) {
      return res.status(403).json({ success: false, message: "Admin not found." });
    }
    if (admin.credits < amount) {
      return res.status(400).json({
        success: false,
        message: `Insufficient admin credits cap: admin has ${admin.credits}, attempted to assign ${amount}.`
      });
    }

    // ── 4) Branches ──────────────────────────────────────────────────────────
    // MANAGER
    if (target === "manager") {
      if (!managerId) {
        return res.status(400).json({ success: false, message: "managerId is required for target='manager'." });
      }

      // validate manager under this admin
      const manager = await User.findOne({ _id: managerId, adminId, role: "manager" }, { _id: 1 }).lean();
      if (!manager) {
        return res.status(404).json({ success: false, message: "Manager not found for this admin." });
      }

      let memberIds = [];
      if (teamId) {
        // team-scoped: ensure this manager owns this team
        const team = await Teams.findOne({ _id: teamId, adminId }, { _id: 1, managerId: 1, members: 1 }).lean();
        if (!team) {
          return res.status(404).json({ success: false, message: "Team not found for this admin." });
        }
        if (String(team.managerId) !== String(managerId)) {
          return res.status(400).json({ success: false, message: "This manager is not the manager of the specified team." });
        }
        memberIds = (team.members || []).map(String);
      } else {
        // all teams managed by this manager
        const teams = await Teams.find({ adminId, managerId }, { _id: 1, members: 1 }).lean();
        memberIds = teams.flatMap(t => (t.members || []).map(String));
      }

      const affectedIds = new Set([String(managerId), ...memberIds]);
      const users = await User.find(
        { _id: { $in: Array.from(affectedIds) }, adminId },
        { _id: 1 }
      ).lean();

      if (users.length > 0) {
        await User.updateMany(
          { _id: { $in: users.map(u => u._id) } },
          { $set: { credits: amount } } // treat as *limit* for each user
        );
      }

      return res.status(200).json({
        success: true,
        message: teamId
          ? "Limit set for manager and this team’s members."
          : "Limit set for manager and members across their teams.",
        summary: {
          scope: teamId ? "team" : "manager-all-teams",
          target,
          managerId,
          teamId: teamId || null,
          setCreditsTo: amount,
          propagatedUserCount: users.length,
          adminCreditsUntouched: admin.credits
        }
      });
    }

    // MEMBER
    if (target === "member") {
      if (!memberId) {
        return res.status(400).json({ success: false, message: "memberId is required for target='member'." });
      }

      if (teamId) {
        // validate membership if team-scoped
        const team = await Teams.findOne({ _id: teamId, adminId }, { _id: 1, members: 1 }).lean();
        if (!team) {
          return res.status(404).json({ success: false, message: "Team not found for this admin." });
        }
        const isInTeam = (team.members || []).some(m => String(m) === String(memberId));
        if (!isInTeam) {
          return res.status(400).json({ success: false, message: "Member is not part of the specified team." });
        }
      }

      const upd = await User.updateOne(
        { _id: memberId, adminId, role: "member" },
        { $set: { credits: amount } }
      );
      if (!upd?.modifiedCount) {
        return res.status(404).json({ success: false, message: "Member not found for this admin." });
      }

      return res.status(200).json({
        success: true,
        message: "Limit set for member.",
        summary: { scope: teamId ? "team" : "individual", target, memberId, setCreditsTo: amount, adminCreditsUntouched: admin.credits }
      });
    }

    // TEAM
    if (target === "team") {
      if (!teamId) {
        return res.status(400).json({ success: false, message: "teamId is required for target='team'." });
      }

      const team = await Teams.findOne({ _id: teamId, adminId }, { _id: 1, managerId: 1, members: 1 }).lean();
      if (!team) {
        return res.status(404).json({ success: false, message: "Team not found for this admin." });
      }

      const ids = new Set();
      if (team.managerId) ids.add(String(team.managerId));
      (team.members || []).forEach(m => ids.add(String(m)));
      if (ids.size === 0) {
        return res.status(200).json({
          success: true,
          message: "No users on this team to set a limit for.",
          summary: { target, teamId, updatedUserIds: [], adminCreditsUntouched: admin.credits }
        });
      }

      const users = await User.find(
        { _id: { $in: Array.from(ids) }, adminId },
        { _id: 1 }
      ).lean();

      if (users.length > 0) {
        await User.updateMany(
          { _id: { $in: users.map(u => u._id) } },
          { $set: { credits: amount } }
        );
      }

      return res.status(200).json({
        success: true,
        message: "Limit set for team manager and all members.",
        summary: {
          scope: "team",
          target,
          teamId,
          setCreditsTo: amount,
          updatedUserIds: users.map(u => String(u._id)),
          adminCreditsUntouched: admin.credits
        }
      });
    }

    return res.status(400).json({ success: false, message: "Invalid target." });
  } catch (err) {
    await logException({
         url: req.originalUrl,
         request: req.body,
         func: "assign custom credits",   // hardcoded function name/message
         clientEmail: req.user.email || "",
         adminId:req.user?.role === "admin"
      ? req.user?.id
      : req.user?.adminId,
         plan: req.user.planName,
         error: err,
       })
    return res.status(500).json({ success: false, message: "Internal server error.", error: err?.message });
  }
};


// Remove the assigned manager from a team (ADMIN ONLY)
const removeManagerFromTeam = async (req, res) => {
  try {
    const role = req.user.role;
    const adminId = String(req.user._id);
    const teamId = String(req.params.teamId || req.body.teamId || "").trim();
    const managerId = String(req.params.managerId || req.body.managerId || "").trim();

    // ── Guards ────────────────────────────────────────────────────────────────
    if (role !== "admin") {
      return appError(res, 403, false, "only admins can remove a manager from a team", null);
    }
    if (!teamId)   return appError(res, 400, false, "teamId is required", null);
    if (!managerId) return appError(res, 400, false, "managerId is required", null);

    // ── 1) Load team in admin scope ───────────────────────────────────────────
    const team = await Teams.findOne(
      { _id: teamId, adminId },                       // ensure the team belongs to this admin
      { _id: 1, name: 1, adminId: 1, managerId: 1 }   // small projection
    ).lean();

    if (!team) {
      return appError(res, 404, false, "team not found (or not in your scope)", null);
    }

    // ── 2) Check current assignment ───────────────────────────────────────────
    const assignedManagerId = team.managerId ? String(team.managerId) : null;

    if (!assignedManagerId) {
      // team has no manager; nothing to do
      return res.status(200).json({
        success: true,
        message: "Team currently has no manager assigned; nothing to remove.",
        adminId,
        teamId: team._id,
        teamName: team.name,
        removed: false,
        removedManagerId: null,
        reason: "no_manager_assigned"
      });
    }

    if (assignedManagerId !== managerId) {
      // a manager is assigned, but it's not the one provided
      return res.status(200).json({
        success: true,
        message: "The provided manager is not assigned to this team; nothing removed.",
        adminId,
        teamId: team._id,
        teamName: team.name,
        currentManagerId: assignedManagerId,
        requestedManagerId: managerId,
        removed: false,
        reason: "mismatch"
      });
    }

    // ── 3) Atomic unassign (only if the same manager is currently set) ────────
    const result = await Teams.updateOne(
      { _id: team._id, adminId, managerId },  // conditionally match to avoid races
      { $unset: { managerId: "" } }           // or: { $set: { managerId: null } }
    );

    const changed = result.modifiedCount > 0;

    return res.status(200).json({
      success: true,
      message: changed
        ? "Manager removed from team."
        : "No change; manager may have been unassigned concurrently.",
      adminId,
      teamId: team._id,
      teamName: team.name,
      removed: changed,
      removedManagerId: changed ? managerId : null
    });
  } catch (err) {
    console.error("removeManagerFromTeam error:", err);
    await logException({
         url: req.originalUrl,
         request: req.body,
         func: "remove manager from team",   // hardcoded function name/message
         clientEmail: req.user.email || "",
         adminId:req.user?.role === "admin"
      ? req.user?.id
      : req.user?.adminId,
         plan: req.user.planName,
         error: err,
       })
    return appError(res, 500, false, "Internal server error", err);
  }
};

const remaneTeam = async (req, res) => {
  try{
     const { id } = req.params;
    const { name } = req.body;
  const role = req.user.role;
  const userId = req.user.id;
    console.log(role)
    if (!name) {
      return res.status(400).json({ success: false, message: "Team name is required." });
    }
  if (!["admin", "manager"].includes(role)) {
  return appError(res, 403, false, "Only admin or manager can update team name", null);
}
   const findListToUpdate = await Teams.findById(id);
  
      if (!findListToUpdate) {
        return res.status(404).json({ success: false, message: "No team with this id." });
      }
       const newName = name.trim();
      const currentName = (findListToUpdate.name || "").trim();
  
      // Block if user tries to set the same name (case-insensitive)
      if (currentName.toLowerCase() === newName.toLowerCase()) {
        return res.status(409).json({
          success: false,
          message: "New name must be different from the current name.",
        });
      }
       const existingList = await Teams.findOne({ adminId: userId, name });
  
      if (existingList) {
        return res.status(400).send({ error: "A list team this name already exists for this user." });
      }
      const updatedList = await Teams.findByIdAndUpdate(
        id,
        { name },
        { new: true }
      );
      await logActivity({
  action: "update team name",
  description: {
    previousName: currentName,
    newName: newName
  },
  clientEmail: req.user.email || "",
  plan: req.user.planName || "starter",
  adminId: req.user.role === "admin" ? req.user._id : req.user.adminId,
  portal: "Client",
});
      return res.status(200).json({
        success: true,
        message: "team name updated successfully.",
        data: updatedList,
      });
  }
      
     catch (error) {
      await logException({
           url: req.originalUrl,
            method: req.method,
           request: req.body,
           func: "update team name",   // hardcoded function name/message
           clientEmail: req.user.email || "",
            adminId:req.user?.role === "admin"
        ? req.user?.id
        : req.user?.adminId,
           plan: req.user.planName,
           error: error,
         })
      console.error(error);
      return res.status(500).json({
        success: false,
        message: "Internal server error.",
      });
    }
}



const deleteTeam = async (req, res) => {
  try {
    // ── Auth: only admin ───────────────────────────────────────────────
    if (req.user?.role !== "admin") {
      return appError(res, 403, false, "Only admins can delete teams.", null);
    }
    const adminId = String(req.user._id);

    const { ids } = req.body;

    // ── Validate body ───────────────────────────────────────────────────
    if (!Array.isArray(ids)) {
      return appError(res, 400, false, "Please provide an array of IDs to delete.", null);
    }
    if (ids.length === 0) {
      return appError(res, 400, false, "No IDs provided for deletion.", null);
    }

    // ── Normalize & validate ObjectIds ──────────────────────────────────
    const validObjIds = [];
    const invalidIds = [];
    for (const rawId of [...new Set(ids.map(String))]) {
      if (mongoose.Types.ObjectId.isValid(rawId)) validObjIds.push(new mongoose.Types.ObjectId(rawId));
      else invalidIds.push(rawId);
    }

    if (validObjIds.length === 0) {
      return appError(res, 400, false, "No valid IDs provided.", { invalidIds });
    }

    // ── Fetch teams that belong to this admin ───────────────────────────
    const teamsToDelete = await Teams.find({
      _id: { $in: validObjIds },
      adminId: adminId, // tenant scope
    }).select("_id name");

    if (teamsToDelete.length === 0) {
      return appError(res, 404, false, "No teams found for the provided IDs.", { invalidIds });
    }

    const foundIds = teamsToDelete.map(t => t._id);
    const notFoundIds = validObjIds
      .filter(oid => !foundIds.some(fid => String(fid) === String(oid)))
      .map(oid => String(oid));

    // ── Perform deleteMany in one go ────────────────────────────────────
    const deleteResult = await Teams.deleteMany({
      _id: { $in: foundIds },
      adminId: adminId,
    });

    // ── Activity log (who, what) ────────────────────────────────────────
    try {
      await logActivity({
        action: "delete teams",
        description: {
           deletedTeams: teamsToDelete.map(t => ({
            _id: String(t._id),
            name: t.name || "",
          })),
          deletedBy: {
            id: String(req.user._id),
            name: req.user.name || "",
            
          },
         
          
        },
        clientEmail: req.user.email || "",
        plan: req.user.planName || "",
        adminId, // for your ActivityLog schema
      });
    } catch (logErr) {
      // Don't block main flow on activity log failure
      console.error("Activity log failed:", logErr);
    }

    // ── Respond ─────────────────────────────────────────────────────────
    return appError(res, 200, true, "Teams deletion processed.", {
      totalAttempted: ids.length,
      deletedCount: deleteResult.deletedCount || 0,
      invalidIds,
      notFoundIds,
      deletedTeams: teamsToDelete.map(t => ({ _id: String(t._id), name: t.name || "" })),
    });
  } catch (error) {
    // note: was `err` in your snippet—use the caught `error`
    try {
      await logException({
        url: req.originalUrl,
        method: req.method,
        request: req.body,
        func: "delete team",
        clientEmail: req.user?.email || "",
        adminId: req.user?.role === "admin" ? req.user?.id : req.user?.adminId,
        plan: req.user?.planName,
        error, // keep original stack/message
      });
    } catch (_) {}
    return appError(res, 500, false, "Error deleting teams.", error?.message || "Unknown error");
  }
};
async function resolveAdminRootId(user) {
  if (!user) return null;
  if (user.role === "admin") return String(user._id);

  if (user.adminId) return String(user.adminId);

  const doc = await User.findById(user._id).select("_id adminId role").lean();
  return doc?.adminId ? String(doc.adminId) : null;
};




const getMyTeams = async (req, res) => {
  try {
    const role = req.user?.role;
    const userId = String(req.user?._id || "");
    if (!userId || !role) {
      return appError(res, 401, false, "Unauthorized", null);
    }

    // optional search by team name
    const search = (req.query.search || "").trim();
    const nameFilter = search
      ? { name: { $regex: search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), $options: "i" } }
      : {};

    // resolve admin root id
    const adminRootId = await resolveAdminRootId(req.user);
    if (!adminRootId) {
      return appError(res, 400, false, "Unable to resolve admin scope for user.", null);
    }

    let baseFilter = {};
    let mode = role;

   // inside getMyTeams controller:

if (role === "admin") {
  baseFilter = {
    adminId: new mongoose.Types.ObjectId(adminRootId),
    ...nameFilter,
  };
} else if (role === "manager") {
  // ✅ show only teams assigned to this manager
  baseFilter = {
    adminId: new mongoose.Types.ObjectId(adminRootId),
    managerId: new mongoose.Types.ObjectId(userId),
    ...nameFilter,
  };
} else if (role === "member") {
  baseFilter = {
    adminId: new mongoose.Types.ObjectId(adminRootId),
    $or: [
      { "members._id": new mongoose.Types.ObjectId(userId) },
      { "members.userId": new mongoose.Types.ObjectId(userId) },
      { members: new mongoose.Types.ObjectId(userId) }, // if members is array of ObjectId strings
    ],
    ...nameFilter,
  };
}
else {
      return appError(res, 403, false, "Unsupported role.", null);
    }

    const projection = {
      _id: 1,
      name: 1,
      
    };

    const teams = await Teams.find(baseFilter).select(projection).sort({ createdAt: -1 }).lean();

    return appError(res, 200, true, "Teams fetched", {
      mode,           // 'admin' | 'manager' | 'member'
      adminId: adminRootId,
      total: teams.length,
      teams,
    });
  } catch (error) {
    return appError(res, 500, false, "Failed to fetch teams", error?.message || "Unknown error");
  }
};







module.exports = {createTeam, assignTeamToManager,adminAssignCredits, addMembersToTeam , removeMemberFromTeam, removeManagerFromTeam, getTeam, remaneTeam, deleteTeam, getMyTeams}