require("dotenv").config({ quiet: true });
const mongoose = require("mongoose");
const bcrypt = require("bcryptjs");
const Permission = require("./models/Permission");
const Role = require("./models/Role");
const User = require("./models/User");
const DEFAULT_DATA = require("./seed-data");

// Xóa dữ liệu cũ của 3 collection rồi tạo lại. Dùng chung cho `node seed.js` và bộ test.
async function seed({ PERMISSIONS, ROLES, USERS } = DEFAULT_DATA) {
  await Promise.all([Permission.deleteMany({}), Role.deleteMany({}), User.deleteMany({})]);
  await Promise.all([Permission.init(), Role.init(), User.init()]); // tạo unique index

  await Permission.insertMany(PERMISSIONS);
  const roles = await Role.insertMany(ROLES);
  const roleId = Object.fromEntries(roles.map((r) => [r.code, r._id]));

  const users = [];
  for (const u of USERS) {
    users.push(
      await User.create({
        email: u.email,
        fullName: u.fullName,
        phone: u.phone ?? null,
        passwordHash: await bcrypt.hash(u.password, 10),
        roles: u.roles.map((code) => roleId[code]),
        status: u.status || "active",
      })
    );
  }
  return { permissions: PERMISSIONS.length, roles, users };
}

module.exports = seed;

if (require.main === module) {
  (async () => {
    try {
      await mongoose.connect(process.env.MONGODB_URI);
      const r = await seed();
      console.log(`Đã tạo ${r.permissions} quyền, ${r.roles.length} vai trò, ${r.users.length} người dùng.`);
    } catch (err) {
      console.error("Seed lỗi:", err.message);
      process.exitCode = 1;
    } finally {
      await mongoose.disconnect();
    }
  })();
}
