import mongoose from "mongoose";
import Organization from "../models/Organization.js";
import OrganizationMembership from "../models/OrganizationMembership.js";
import OrganizationAdmin from "../models/OrganizationAdmin.js";
import User from "../models/User.js";
import Ride from "../models/Ride.js";
import Booking from "../models/Booking.js";
import DriverApplication from "../models/DriverApplication.js";
import Report from "../models/Report.js";
import AdminAuditLog from "../models/AdminAuditLog.js";
import Rating from "../models/Rating.js";
import notificationService from "../services/notification.service.js";

const pageQuery = (query, maxLimit = 100) => {
  const page = query.page === undefined ? 1 : Number(query.page);
  const limit = query.limit === undefined ? 20 : Number(query.limit);
  if (!Number.isSafeInteger(page) || page < 1 || !Number.isSafeInteger(limit) || limit < 1 || limit > maxLimit) return null;
  return { page, limit, skip: (page - 1) * limit };
};

const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export const createOrganizationDashboardController = ({
  OrganizationModel = Organization,
  MembershipModel = OrganizationMembership,
  AdminModel = OrganizationAdmin,
  UserModel = User,
  RideModel = Ride,
  BookingModel = Booking,
  DriverApplicationModel = DriverApplication,
  ReportModel = Report,
  AuditModel = AdminAuditLog,
  RatingModel = Rating,
  notifications = { notifyAfterCommit: async () => {} },
  mongooseInstance = mongoose,
  logger = console,
} = {}) => {
  const organizationFor = async (req) => {
    const id = req.organizationId;
    if (!id) return null;
    return OrganizationModel.findById(id).lean();
  };

  const overview = async (req, res) => {
    try {
      const organization = await organizationFor(req);
      if (!organization) return res.status(404).json({ success: false, message: "Organization not found" });
      const memberFilter = { organization: req.organizationId };
      const currentMemberFilter = {
        ...memberFilter,
        status: { $in: ["active", "suspended"] },
      };
      const [memberships, memberCount, verifiedCount, pendingMembers, adminCount, pendingReports] = await Promise.all([
        MembershipModel.find(currentMemberFilter).select("user").lean(),
        MembershipModel.countDocuments(currentMemberFilter),
        MembershipModel.countDocuments({ ...memberFilter, status: "active" }),
        MembershipModel.countDocuments({ ...memberFilter, status: "pending" }),
        AdminModel.countDocuments({ organization: req.organizationId, type: "sub", status: "active" }),
        ReportModel.countDocuments({ organization: req.organizationId, status: { $in: ["pending", "open", "under_review"] } }),
      ]);
      const memberIdList = memberships.map((item) => item.user);
      const driverApplications = await DriverApplicationModel.find({
        user: { $in: memberIdList },
      }).select("user status").lean();
      const appForOrg = driverApplications;
      const pendingApplications = appForOrg.filter((item) => item.status === "pending").length;
      const activeDrivers = appForOrg.filter((item) => item.status === "approved").length;
      const organizationRides = await RideModel.find({
        organization: req.organizationId,
        driver: { $in: memberIdList },
      }).select("_id driver").lean();
      const organizationRideIds = new Set(organizationRides.map((ride) => String(ride._id)));
      const rideCount = organizationRideIds.size;
      const orgRides = await RideModel.find({ _id: { $in: [...organizationRideIds].map((id) => new mongooseInstance.Types.ObjectId(id)) } }).select("status").lean();
      const activeRideCount = orgRides.filter((ride) => ride.status === "scheduled").length;
      const completedRideCount = orgRides.filter((ride) => ride.status === "completed").length;
      const bookingCount = await BookingModel.countDocuments({ ride: { $in: [...organizationRideIds].map((id) => new mongooseInstance.Types.ObjectId(id)) } });

      const mainAdminAssignment = await AdminModel.findOne({ organization: req.organizationId, type: "main", status: "active" })
        .populate("user", "name email phone profileImageUrl")
        .lean();
      return res.status(200).json({
        success: true,
        organization: {
          id: organization._id,
          name: organization.name,
          shortName: organization.shortName || null,
          logoUrl: organization.logoUrl || "",
          type: organization.type,
          country: organization.country || null,
          state: organization.state || null,
          city: organization.city || null,
          address: organization.address || null,
          website: organization.website || null,
          approvalStatus: organization.approvalStatus || "approved",
          isActive: organization.isActive !== false,
          mainAdmin: mainAdminAssignment?.user || null,
        },
        statistics: {
          totalMembers: memberCount,
          activeMembers: verifiedCount,
          pendingMembershipRequests: pendingMembers,
          activeDrivers,
          pendingDriverApplications: pendingApplications,
          activeSubAdmins: adminCount,
          totalRides: rideCount,
          activeRides: activeRideCount,
          completedRides: completedRideCount,
          totalBookings: bookingCount,
          pendingComplaints: pendingReports,
        },
      });
    } catch (error) {
      logger.error("Organization dashboard overview error:", error.message);
      return res.status(500).json({ success: false, message: "Unable to load organization overview" });
    }
  };

  const analytics = async (req, res) => {
    try {
      const query = req.query || {};
      const granularity = ["daily", "weekly", "monthly"].includes(query.granularity)
        ? query.granularity
        : "daily";
      let from = null;
      let to = null;
      if (query.from !== undefined) {
        from = new Date(query.from);
        if (Number.isNaN(from.getTime())) {
          return res.status(400).json({ success: false, message: "Invalid from date" });
        }
      }
      if (query.to !== undefined) {
        to = new Date(query.to);
        if (Number.isNaN(to.getTime())) {
          return res.status(400).json({ success: false, message: "Invalid to date" });
        }
        to = new Date(to);
        to.setHours(23, 59, 59, 999);
      }
      if (from && to && from > to) {
        return res.status(400).json({ success: false, message: "Invalid date range" });
      }
      const dateRange = (field) => {
        if (!from && !to) return {};
        return {
          [field]: {
            ...(from ? { $gte: from } : {}),
            ...(to ? { $lte: to } : {}),
          },
        };
      };

      const memberships = await MembershipModel.find({
        organization: req.organizationId,
        status: { $in: ["active", "suspended"] },
        ...dateRange("createdAt"),
      }).select("user createdAt").lean();
      const memberIds = memberships.map((item) => item.user);
      const rides = await RideModel.find({
        organization: req.organizationId,
        ...dateRange("createdAt"),
      }).select("status createdAt departureTime pickupLocationName dropLocationName driver").sort({ createdAt: 1 }).lean();
      const rideIds = rides.map((ride) => ride._id);
      const bookings = await BookingModel.find({
        ride: { $in: rideIds },
        ...dateRange("createdAt"),
      }).select("status createdAt passenger").lean();
      const byDay = new Map();
      for (const ride of rides) {
        const key = ride.createdAt ? new Date(ride.createdAt).toISOString().slice(0, 10) : "unknown";
        const row = byDay.get(key) || { date: key, rides: 0, bookings: 0 };
        row.rides += 1;
        byDay.set(key, row);
      }
      for (const booking of bookings) {
        const key = booking.createdAt ? new Date(booking.createdAt).toISOString().slice(0, 10) : "unknown";
        const row = byDay.get(key) || { date: key, rides: 0, bookings: 0 };
        row.bookings += 1;
        byDay.set(key, row);
      }
      const routes = new Map();
      for (const ride of rides) {
        const key = `${ride.pickupLocationName || "Unknown"} → ${ride.dropLocationName || "Unknown"}`;
        routes.set(key, (routes.get(key) || 0) + 1);
      }
      const passengers = new Set(bookings.map((booking) => String(booking.passenger))).size;
      const driverIds = new Set(rides.map((ride) => String(ride.driver))).size;
      const periodKey = (dateValue) => {
        const date = new Date(dateValue);
        if (Number.isNaN(date.getTime())) return "unknown";
        if (granularity === "monthly") return date.toISOString().slice(0, 7);
        if (granularity === "weekly") {
          const utc = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
          const day = utc.getUTCDay() || 7;
          utc.setUTCDate(utc.getUTCDate() - day + 1);
          return utc.toISOString().slice(0, 10);
        }
        return date.toISOString().slice(0, 10);
      };
      const grouped = new Map();
      for (const ride of rides) {
        const key = periodKey(ride.createdAt);
        const row = grouped.get(key) || { period: key, rides: 0, bookings: 0 };
        row.rides += 1;
        grouped.set(key, row);
      }
      for (const booking of bookings) {
        const key = periodKey(booking.createdAt);
        const row = grouped.get(key) || { period: key, rides: 0, bookings: 0 };
        row.bookings += 1;
        grouped.set(key, row);
      }
      const memberRegistrations = memberships.reduce((rows, membership) => {
        const key = periodKey(membership.createdAt);
        const row = rows.find((value) => value.period === key);
        if (row) row.members += 1;
        else rows.push({ period: key, members: 1 });
        return rows;
      }, []);
      const rideStatusDistribution = rides.reduce((rows, ride) => {
        const status = ride.status || "unknown";
        const row = rows.find((value) => value.status === status);
        if (row) row.count += 1;
        else rows.push({ status, count: 1 });
        return rows;
      }, []);
      return res.status(200).json({
        success: true,
        analytics: {
          activity: [...byDay.values()].sort((a, b) => a.date.localeCompare(b.date)),
          trends: [...grouped.values()].sort((a, b) => a.period.localeCompare(b.period)),
          rideStatusDistribution,
          memberRegistrations,
          granularity,
          passengerVsDriver: { passengers, drivers: driverIds },
          activeRoutes: [...routes.entries()].map(([route, count]) => ({ route, count })).sort((a, b) => b.count - a.count).slice(0, 10),
        },
      });
    } catch (error) {
      logger.error("Organization dashboard analytics error:", error.message);
      return res.status(500).json({ success: false, message: "Unable to load organization analytics" });
    }
  };

  const members = async (req, res) => {
    const pagination = pageQuery(req.query || {});
    if (!pagination) return res.status(400).json({ success: false, message: "Invalid pagination" });
    const search = typeof req.query.search === "string" ? req.query.search.trim() : "";
    const membershipFilter = { organization: req.organizationId };
    if (req.query.status) {
      if (!["active", "suspended", "unlinked"].includes(req.query.status)) {
        return res.status(400).json({ success: false, message: "Invalid organization member status" });
      }
      membershipFilter.status = req.query.status;
    } else {
      membershipFilter.status = { $in: ["active", "suspended"] };
    }
    const memberships = await MembershipModel.find(membershipFilter)
      .select("user organizationEmail status requestedAccountType requestedAt reviewedAt rejectionReason verificationSource createdAt")
      .lean();
    let userIds = memberships.map((item) => item.user);
    const userFilter = { _id: { $in: userIds }, role: { $in: ["user", "passenger", "driver"] } };
    if (search) {
      const pattern = new RegExp(escapeRegex(search), "i");
      userFilter.$or = [{ name: pattern }, { email: pattern }, { phone: pattern }];
    }
    if (req.query.role) {
      if (!["passenger", "driver"].includes(req.query.role)) {
        return res.status(400).json({ success: false, message: "Invalid organization member account type" });
      }
      userFilter.role = req.query.role === "passenger"
        ? { $in: ["user", "passenger"] }
        : "driver";
    }
    const [users, total] = await Promise.all([
      UserModel.find(userFilter).select("name email phone profileImageUrl role isActive verificationStatus createdAt").sort({ createdAt: -1 }).skip(pagination.skip).limit(pagination.limit).lean(),
      UserModel.countDocuments(userFilter),
    ]);
    const membershipByUser = new Map(memberships.map((item) => [String(item.user), item]));
    return res.status(200).json({
      success: true,
      members: users.map((user) => ({
        id: user._id,
        name: user.name,
        email: user.email,
        phone: user.phone,
        role: user.role,
        isActive: user.isActive !== false,
        identityVerificationStatus: user.verificationStatus || "pending",
        membership: membershipByUser.get(String(user._id)) || null,
      })),
      page: pagination.page,
      limit: pagination.limit,
      total,
      totalPages: Math.ceil(total / pagination.limit),
    });
  };

  const memberDetails = async (req, res) => {
    if (!mongooseInstance.isValidObjectId(req.params.memberId)) return res.status(400).json({ success: false, message: "Invalid member ID" });
    const membership = await MembershipModel.findOne({ organization: req.organizationId, user: req.params.memberId }).lean();
    if (!membership) return res.status(404).json({ success: false, message: "Organization member not found" });
    const user = await UserModel.findById(req.params.memberId).select("name email phone profileImageUrl role isActive verificationStatus createdAt").lean();
    if (!user) return res.status(404).json({ success: false, message: "User not found" });
    return res.status(200).json({ success: true, member: { ...user, membership } });
  };

  const updateMemberMembership = async (req, res) => {
    if (!mongooseInstance.isValidObjectId(req.params.memberId)) return res.status(400).json({ success: false, message: "Invalid member ID" });
    const { status } = req.body || {};
    if (!["active", "suspended", "unlinked"].includes(status)) {
      return res.status(400).json({ success: false, message: "Membership requests must be reviewed from the requests page" });
    }
    const session = await mongooseInstance.startSession();
    let membership;
    let notification;
    try {
      await session.withTransaction(async () => {
        membership = await MembershipModel.findOne({
          organization: req.organizationId,
          user: req.params.memberId,
        }).session(session);
        if (!membership) {
          const error = new Error("Organization member not found");
          error.statusCode = 404;
          throw error;
        }
        const previous = membership.status;
        const requiredPermission = status === "active"
          ? "members.reactivate"
          : status === "suspended"
            ? "members.suspend"
            : "members.remove";
        if (
          req.user?.role !== "superAdmin" &&
          req.organizationAdmin?.type === "sub" &&
          !req.organizationAdmin.permissions?.includes(requiredPermission)
        ) {
          const error = new Error(`Organization permission required: ${requiredPermission}`);
          error.statusCode = 403;
          error.code = "ORGANIZATION_PERMISSION_REQUIRED";
          throw error;
        }
        if (
          (status === "active" && previous !== "suspended") ||
          (status === "suspended" && previous !== "active") ||
          (status === "unlinked" && !["active", "suspended"].includes(previous))
        ) {
          const error = new Error("This membership cannot be changed to the requested status");
          error.statusCode = 409;
          throw error;
        }
        const memberUser = await UserModel.findById(membership.user).session(session);
        if (!memberUser) {
          const error = new Error("Organization member account not found");
          error.statusCode = 404;
          throw error;
        }
        membership.status = status;
        membership.emailVerified = false;
        membership.reviewedAt = new Date();
        membership.reviewedBy = req.user._id;
        await membership.save({ session });
        if (status === "active") {
          memberUser.organization = req.organizationId;
          memberUser.organizationMembershipStatus = "active";
        } else {
          if (memberUser.role === "organizationSubAdmin") {
            const adminAssignment = await AdminModel.findOne({
              user: memberUser._id,
              organization: req.organizationId,
              type: "sub",
              status: "active",
            }).session(session);
            if (adminAssignment) {
              const baseRole = adminAssignment.baseRole ||
                (membership.requestedAccountType === "driver" ? "driver" : "passenger");
              adminAssignment.baseRole = baseRole;
              adminAssignment.status = status === "suspended" ? "suspended" : "revoked";
              await adminAssignment.save({ session });
              memberUser.role = baseRole;
              await AuditModel.create([{
                admin: req.user._id,
                organization: req.organizationId,
                action: "subAdmin.status",
                entityType: "subAdmin",
                entityId: adminAssignment._id,
                previousStatus: "active",
                newStatus: adminAssignment.status,
                fieldsChanged: ["status"],
              }], { session });
            }
          }
          if (String(memberUser.organization || "") === String(req.organizationId)) {
            memberUser.organization = undefined;
          }
          memberUser.organizationMembershipStatus = status === "unlinked" ? "unlinked" : "suspended";
        }
        memberUser.organizationEmailVerified = false;
        await memberUser.save({ session });
        const action = status === "active"
          ? "organization.membership.reactivate"
          : status === "suspended"
            ? "organization.membership.suspend"
            : "organization.membership.remove";
        const auditLog = await AuditModel.create([{
          admin: req.user._id,
          organization: req.organizationId,
          action,
          entityType: "organizationMembership",
          entityId: membership._id,
          previousStatus: previous,
          newStatus: status,
          fieldsChanged: ["status", "reviewedAt", "reviewedBy"],
        }], { session });
        notification = {
          recipient: membership.user,
          type: "organization_membership_updated",
          title: "Organization membership updated",
          message: `Your organization membership status is now ${status}.`,
          eventKey: `organization-membership:${auditLog[0]?._id || membership._id}:${status}`,
        };
      });
      await notifications.notifyAfterCommit(notification ? [notification] : []);
      return res.status(200).json({ success: true, message: "Organization membership updated", membership });
    } catch (error) {
      if (error.statusCode) {
        return res.status(error.statusCode).json({
          success: false,
          ...(error.code ? { code: error.code } : {}),
          message: error.message,
        });
      }
      logger.error("Update organization member membership error:", error.message);
      return res.status(500).json({ success: false, message: "Unable to update organization membership" });
    } finally {
      await session.endSession();
    }
  };

  const drivers = async (req, res) => {
    const pagination = pageQuery(req.query || {});
    if (!pagination) return res.status(400).json({ success: false, message: "Invalid pagination" });
    const memberships = await MembershipModel.find({
      organization: req.organizationId,
      status: { $in: ["active", "suspended"] },
    }).select("user").lean();
    const userIds = memberships.map((item) => item.user);
    const filter = { user: { $in: userIds } };
    if (req.query.status) filter.status = req.query.status;
    const [applications, total] = await Promise.all([
      DriverApplicationModel.find(filter)
        .populate("user", "name email phone profileImageUrl role isActive rating ratingCount")
        .sort({ createdAt: -1 })
        .skip(pagination.skip)
        .limit(pagination.limit)
        .lean(),
      DriverApplicationModel.countDocuments(filter),
    ]);
    return res.status(200).json({ success: true, drivers: applications, page: pagination.page, limit: pagination.limit, total, totalPages: Math.ceil(total / pagination.limit) });
  };

  const rides = async (req, res) => {
    const pagination = pageQuery(req.query || {});
    if (!pagination) return res.status(400).json({ success: false, message: "Invalid pagination" });
    const memberships = await MembershipModel.find({
      organization: req.organizationId,
      status: { $in: ["active", "suspended"] },
    }).select("user").lean();
    const userIds = memberships.map((item) => item.user);
    const filter = {
      $or: [
        { organization: req.organizationId },
        { organization: { $exists: false }, driver: { $in: userIds } },
      ],
    };
    if (req.query.status) filter.status = req.query.status;
    if (req.query.search) {
      const pattern = new RegExp(escapeRegex(req.query.search), "i");
      filter.$or = [{ pickupLocationName: pattern }, { dropLocationName: pattern }, { pickupAddress: pattern }, { dropAddress: pattern }];
    }
    if (req.query.driverId && mongooseInstance.isValidObjectId(req.query.driverId)) filter.driver = req.query.driverId;
    const [rideRows, total] = await Promise.all([
      RideModel.find(filter).populate("driver", "name email phone profileImageUrl role").sort({ departureTime: -1 }).skip(pagination.skip).limit(pagination.limit).lean(),
      RideModel.countDocuments(filter),
    ]);
    return res.status(200).json({ success: true, rides: rideRows, page: pagination.page, limit: pagination.limit, total, totalPages: Math.ceil(total / pagination.limit) });
  };

  const rideDetails = async (req, res) => {
    if (!mongooseInstance.isValidObjectId(req.params.rideId)) return res.status(400).json({ success: false, message: "Invalid ride ID" });
    const memberships = await MembershipModel.find({
      organization: req.organizationId,
      status: { $in: ["active", "suspended"] },
    }).select("user").lean();
    const userIds = memberships.map((item) => String(item.user));
    const ride = await RideModel.findById(req.params.rideId).populate("driver", "name email phone profileImageUrl role").lean();
    if (
      !ride ||
      (ride.organization
        ? String(ride.organization) !== String(req.organizationId)
        : !userIds.includes(String(ride.driver._id || ride.driver)))
    ) return res.status(404).json({ success: false, message: "Ride not found in this organization" });
    const bookings = await BookingModel.find({ ride: ride._id }).populate("passenger", "name email phone profileImageUrl role").lean();
    return res.status(200).json({ success: true, ride, bookings });
  };

  const bookings = async (req, res) => {
    const pagination = pageQuery(req.query || {});
    if (!pagination) return res.status(400).json({ success: false, message: "Invalid pagination" });
    const memberships = await MembershipModel.find({
      organization: req.organizationId,
      status: { $in: ["active", "suspended"] },
    }).select("user").lean();
    const userIds = memberships.map((item) => item.user);
    const rideIds = (await RideModel.find({
      $or: [
        { organization: req.organizationId },
        { organization: { $exists: false }, driver: { $in: userIds } },
      ],
    }).select("_id").lean()).map((ride) => ride._id);
    const filter = { ride: { $in: rideIds } };
    if (req.query.status) filter.status = req.query.status;
    const [bookingRows, total] = await Promise.all([
      BookingModel.find(filter)
        .populate("passenger", "name email phone profileImageUrl role")
        .populate({ path: "ride", populate: { path: "driver", select: "name email phone profileImageUrl" } })
        .sort({ createdAt: -1 })
        .skip(pagination.skip)
        .limit(pagination.limit)
        .lean(),
      BookingModel.countDocuments(filter),
    ]);
    return res.status(200).json({ success: true, bookings: bookingRows, page: pagination.page, limit: pagination.limit, total, totalPages: Math.ceil(total / pagination.limit) });
  };

  const complaints = async (req, res) => {
    const pagination = pageQuery(req.query || {});
    if (!pagination) return res.status(400).json({ success: false, message: "Invalid pagination" });
    const filter = { organization: req.organizationId };
    if (req.query.status) filter.status = req.query.status;
    if (req.query.category) filter.category = req.query.category;
    const [rows, total] = await Promise.all([
      ReportModel.find(filter)
        .select("-internalNotes")
        .populate("user", "name email phone profileImageUrl")
        .populate("booking", "status seatsBooked totalPrice")
        .populate("ride", "pickupLocationName dropLocationName departureTime status")
        .populate("assignedTo", "name email")
        .sort({ createdAt: -1 })
        .skip(pagination.skip)
        .limit(pagination.limit)
        .lean(),
      ReportModel.countDocuments(filter),
    ]);
    return res.status(200).json({ success: true, complaints: rows, page: pagination.page, limit: pagination.limit, total, totalPages: Math.ceil(total / pagination.limit) });
  };

  const updateComplaint = async (req, res) => {
    if (!mongooseInstance.isValidObjectId(req.params.complaintId)) return res.status(400).json({ success: false, message: "Invalid complaint ID" });
    const complaint = await ReportModel.findOne({ _id: req.params.complaintId, organization: req.organizationId });
    if (!complaint) return res.status(404).json({ success: false, message: "Complaint not found in this organization" });
    const { status, reason, note, assignedTo } = req.body || {};
    if (status && !["open", "under_review", "resolved", "rejected", "reviewed"].includes(status)) {
      return res.status(400).json({ success: false, message: "Invalid complaint status" });
    }
    if (status === "resolved" || status === "rejected") {
      if (typeof reason !== "string" || reason.trim().length < 5) return res.status(400).json({ success: false, message: "A resolution reason is required" });
      complaint.reviewReason = reason.trim();
      complaint.reviewedBy = req.user._id;
      complaint.reviewedAt = new Date();
    }
    if (typeof note === "string" && note.trim()) {
      complaint.internalNotes.push({ note: note.trim(), actor: req.user._id, at: new Date() });
    }
    if (assignedTo && mongooseInstance.isValidObjectId(assignedTo)) complaint.assignedTo = assignedTo;
    if (status) complaint.status = status;
    await complaint.save();
    await AuditModel.create({
      admin: req.user._id,
      organization: req.organizationId,
      action: "report.review",
      entityType: "report",
      entityId: complaint._id,
      previousStatus: complaint.status,
      newStatus: status || complaint.status,
      reason,
      fieldsChanged: ["status", "assignedTo", "internalNotes"].filter((field) => field === "status" || field === "assignedTo" && assignedTo || field === "internalNotes" && note),
    });
    return res.status(200).json({ success: true, message: "Complaint updated", complaint });
  };

  const reviews = async (req, res) => {
    const pagination = pageQuery(req.query || {});
    if (!pagination) return res.status(400).json({ success: false, message: "Invalid pagination" });
    const memberships = await MembershipModel.find({ organization: req.organizationId }).select("user").lean();
    const userIds = memberships.map((item) => item.user);
    const rideIds = (await RideModel.find({ organization: req.organizationId }).select("_id").lean()).map((ride) => ride._id);
    const filter = {
      $or: [
        { reviewer: { $in: userIds } },
        { reviewee: { $in: userIds } },
        { ride: { $in: rideIds } },
      ],
    };
    const [rows, total] = await Promise.all([
      RatingModel.find(filter)
        .populate("reviewer", "name email profileImageUrl")
        .populate("reviewee", "name email profileImageUrl")
        .populate("ride", "pickupLocationName dropLocationName departureTime")
        .sort({ createdAt: -1 })
        .skip(pagination.skip)
        .limit(pagination.limit)
        .lean(),
      RatingModel.countDocuments(filter),
    ]);
    return res.status(200).json({ success: true, reviews: rows, page: pagination.page, limit: pagination.limit, total, totalPages: Math.ceil(total / pagination.limit) });
  };

  const settings = async (req, res) => {
    const organization = await OrganizationModel.findById(req.organizationId)
      .select("+membershipCodeHash")
      .lean();
    if (!organization) return res.status(404).json({ success: false, message: "Organization not found" });
    return res.status(200).json({
      success: true,
      settings: {
        name: organization.name,
        shortName: organization.shortName || "",
        type: organization.type,
        description: organization.description || "",
        logoUrl: organization.logoUrl || "",
        website: organization.website || "",
        officialEmail: organization.officialEmail || "",
        contactPerson: organization.contactPerson || "",
        contactPhone: organization.contactPhone || "",
        supportEmail: organization.supportEmail || "",
        address: organization.address || "",
        country: organization.country || "",
        state: organization.state || "",
        city: organization.city || "",
        membershipCodeActive: Boolean(organization.membershipCodeHash),
        isActive: organization.isActive !== false,
        approvalStatus: organization.approvalStatus || "approved",
      },
    });
  };

  const updateSettings = async (req, res) => {
    const allowed = new Set([
      "shortName", "description", "website", "supportEmail",
      "address", "country", "state", "city", "contactPerson", "contactPhone",
    ]);
    const body = req.body || {};
    if (Object.keys(body).some((field) => !allowed.has(field)) || !Object.keys(body).length) {
      return res.status(400).json({ success: false, message: "Only allowed organization display settings may be updated" });
    }
    const organization = await OrganizationModel.findById(req.organizationId);
    if (!organization) return res.status(404).json({ success: false, message: "Organization not found" });
    const fieldsChanged = [];
    for (const [field, value] of Object.entries(body)) {
      if (typeof value !== "string" || value.length > (field === "description" ? 2000 : 500)) {
        return res.status(400).json({ success: false, message: `Invalid value for ${field}` });
      }
      organization[field] = value.trim();
      fieldsChanged.push(field);
    }
    await organization.save();
    await AuditModel.create({
      admin: req.user._id,
      organization: organization._id,
      action: "organization.update",
      entityType: "organization",
      entityId: organization._id,
      fieldsChanged,
    });
    return res.status(200).json({ success: true, message: "Organization settings updated" });
  };

  const auditLogs = async (req, res) => {
    const pagination = pageQuery(req.query || {});
    if (!pagination) return res.status(400).json({ success: false, message: "Invalid pagination" });
    const [logs, total] = await Promise.all([
      AuditModel.find({ organization: req.organizationId })
        .populate("admin", "name email")
        .sort({ createdAt: -1 })
        .skip(pagination.skip)
        .limit(pagination.limit)
        .lean(),
      AuditModel.countDocuments({ organization: req.organizationId }),
    ]);
    return res.status(200).json({ success: true, logs, page: pagination.page, limit: pagination.limit, total, totalPages: Math.ceil(total / pagination.limit) });
  };

  const csvExport = async (req, res) => {
    const type = req.query.type;
    if (!["members", "drivers", "rides", "bookings", "complaints", "monthly"].includes(type)) {
      return res.status(400).json({ success: false, message: "Invalid export report type" });
    }
    if (req.query.from && Number.isNaN(new Date(req.query.from).getTime())) return res.status(400).json({ success: false, message: "Invalid from date" });
    if (req.query.to && Number.isNaN(new Date(req.query.to).getTime())) return res.status(400).json({ success: false, message: "Invalid to date" });
    const from = req.query.from ? new Date(req.query.from) : null;
    const to = req.query.to ? new Date(req.query.to) : null;
    if (from && to && from > to) return res.status(400).json({ success: false, message: "Invalid date range" });
    const dateFilter = from || to ? {
      createdAt: {
        ...(from ? { $gte: from } : {}),
        ...(to ? { $lte: to } : {}),
      },
    } : {};

    let headers = [];
    let rows = [];
    const memberships = await MembershipModel.find({
      organization: req.organizationId,
      status: { $in: ["active", "suspended"] },
    }).select("user organizationEmail status requestedAccountType requestedAt reviewedAt createdAt").lean();
    const userIds = memberships.map((item) => item.user);
    if (type === "members") {
      const users = await UserModel.find({ _id: { $in: userIds } }).select("name email phone profileImageUrl role isActive verificationStatus").lean();
      const membershipByUser = new Map(memberships.map((item) => [String(item.user), item]));
      headers = ["Member ID", "Name", "Email", "Phone", "Role", "Membership Status", "Email Verified", "Joined"];
      rows = users.map((user) => {
        const membership = membershipByUser.get(String(user._id));
        return [user._id, user.name, user.email, user.phone, user.role, membership?.status || "unlinked", membership?.emailVerified ? "yes" : "no", membership?.createdAt || ""];
      });
    } else if (type === "drivers") {
      const apps = await DriverApplicationModel.find({ user: { $in: userIds }, ...dateFilter }).populate("user", "name email phone profileImageUrl").lean();
      headers = ["Application ID", "Name", "Email", "Status", "Vehicle Type", "Vehicle Number", "Created"];
      rows = apps.map((item) => [item._id, item.user?.name || "", item.user?.email || "", item.status, item.vehicleType, item.vehicleNumber, item.createdAt]);
    } else if (type === "rides") {
      const rides = await RideModel.find({
        $or: [
          { organization: req.organizationId },
          { organization: { $exists: false }, driver: { $in: userIds } },
        ],
        ...dateFilter,
      }).populate("driver", "name email profileImageUrl").lean();
      headers = ["Ride ID", "Driver", "Pickup", "Destination", "Departure", "Status", "Total Seats", "Available Seats"];
      rows = rides.map((ride) => [ride._id, ride.driver?.name || "", ride.pickupLocationName || "", ride.dropLocationName || "", ride.departureTime, ride.status, ride.totalSeats, ride.availableSeats]);
    } else if (type === "bookings") {
      const rideIds = (await RideModel.find({
        $or: [
          { organization: req.organizationId },
          { organization: { $exists: false }, driver: { $in: userIds } },
        ],
      }).select("_id").lean()).map((ride) => ride._id);
      const bookingRows = await BookingModel.find({ ride: { $in: rideIds }, ...dateFilter }).populate("passenger", "name email profileImageUrl").populate("ride", "_id").lean();
      headers = ["Booking ID", "Passenger", "Ride", "Seats", "Total Price", "Status", "Created"];
      rows = bookingRows.map((booking) => [booking._id, booking.passenger?.name || "", booking.ride?._id || "", booking.seatsBooked, booking.totalPrice, booking.status, booking.createdAt]);
    } else if (type === "complaints") {
      const reports = await ReportModel.find({ organization: req.organizationId, ...dateFilter }).populate("user", "name email profileImageUrl").lean();
      headers = ["Complaint ID", "Reporter", "Category", "Status", "Description", "Created"];
      rows = reports.map((report) => [report._id, report.user?.name || "", report.category || report.type, report.status, report.description, report.createdAt]);
    } else {
      const rides = await RideModel.find({
        $or: [
          { organization: req.organizationId },
          { organization: { $exists: false }, driver: { $in: userIds } },
        ],
        ...dateFilter,
      }).select("createdAt").lean();
      const counts = new Map();
      for (const ride of rides) {
        const month = new Date(ride.createdAt).toISOString().slice(0, 7);
        counts.set(month, (counts.get(month) || 0) + 1);
      }
      headers = ["Month", "Ride Count"];
      rows = [...counts.entries()].sort((a, b) => a[0].localeCompare(b[0]));
    }
    const csvCell = (value) => `"${String(value ?? "").replaceAll('"', '""')}"`;
    const csv = [headers, ...rows].map((row) => row.map(csvCell).join(",")).join("\r\n");
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="organization-${type}.csv"`);
    return res.status(200).send(csv);
  };

  return {
    overview,
    analytics,
    members,
    memberDetails,
    updateMemberMembership,
    drivers,
    rides,
    rideDetails,
    bookings,
    complaints,
    updateComplaint,
    reviews,
    settings,
    updateSettings,
    auditLogs,
    csvExport,
  };
};
