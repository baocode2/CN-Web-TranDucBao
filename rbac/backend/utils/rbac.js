const Role = require("../models/Role");
const User = require("../models/User");

const SUPER_ADMIN = "super-admin";

// Những quyền trong danh sách mà người gọi KHÔNG có (dùng chống leo thang đặc quyền)
const missingPermissions = (codes, myPermissions) => [...new Set(codes)].filter((c) => !myPermissions.has(c));

const hasRole = (user, roleId) => (user.roles || []).some((r) => String(r._id || r) === String(roleId));

// user có phải super-admin active cuối cùng không (BR-04)
async function isLastSuperAdmin(user) {
  const sa = await Role.findOne({ code: SUPER_ADMIN });
  if (!sa || user.status !== "active" || !hasRole(user, sa._id)) return false;
  const others = await User.countDocuments({ _id: { $ne: user._id }, status: "active", roles: sa._id });
  return others === 0;
}

// Gỡ vai trò roleId khỏi user có làm mất super-admin cuối cùng không
async function removingLastSuperAdmin(user, role) {
  if (role.code !== SUPER_ADMIN) return false;
  return isLastSuperAdmin(user);
}

module.exports = { missingPermissions, isLastSuperAdmin, removingLastSuperAdmin, hasRole };
