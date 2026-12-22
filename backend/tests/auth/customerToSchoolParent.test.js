const mongoose = require('mongoose');

// No SMS in tests, and the real env object is frozen, so swap in an unfrozen copy.
jest.mock('../../src/common/sms', () => ({ sendOtp: jest.fn(async () => ({ success: true })) }));
jest.mock('../../src/modules/auth/services/sessionIssue.service', () => ({
  issueAuthenticatedSession: jest.fn(async (user) => ({ user, accessToken: 'tok' })),
}));
jest.mock('../../src/config/env', () => ({ ...jest.requireActual('../../src/config/env') }));

const env = require('../../src/config/env');
const { generateUserRefId } = require('../../src/modules/school/utils/refId');
const otpService = require('../../src/modules/auth/services/otp.service');
const studentService = require('../../src/modules/school/services/student.service');
const commissionService = require('../../src/modules/orders/services/commission.service');
const School = require('../../src/database/models/School');
const Student = require('../../src/database/models/Student');
const User = require('../../src/database/models/User');
const ChildProfile = require('../../src/database/models/ChildProfile');

/**
 * The life of a parent who is NOT from any school:
 *   1. signs up on their own as a customer (no school, no child)
 *   2. the school later adds their child using the same mobile number
 *   3. from then on they behave like every other school parent, and the school earns
 *      its commission on their orders.
 *
 * linkParentByPhone is called directly (registerStudent wraps it in a transaction the
 * standalone test server cannot serve), same as studentParentLink.test.js.
 */
describe('outside customer -> later linked to a school', () => {
  const original = { enabled: env.OTP_ENABLED, code: env.OTP_BYPASS_CODE };
  let school;

  beforeAll(() => {
    // No SMS in tests: every OTP becomes the fixed bypass code (4 digits for signup/login).
    env.OTP_ENABLED = false;
    env.OTP_BYPASS_CODE = '1234';
  });
  afterAll(() => {
    env.OTP_ENABLED = original.enabled;
    env.OTP_BYPASS_CODE = original.code;
  });

  const newPhone = () => `9${String(Math.floor(Math.random() * 1e9)).padStart(9, '0')}`;

  const signUpAsCustomer = async (phone, name) => {
    await otpService.requestOtp({ phone, purpose: 'signup_parent' });
    return otpService.verifyCustomerOtp({ phone, otp: '1234', name });
  };

  const makeStudent = () =>
    Student.create({
      schoolId: school._id,
      name: 'Riya',
      schoolRefNo: `S-${Math.random().toString(16).slice(2, 8)}`,
      classGrade: 'Class 3',
      section: 'A',
      status: 'active',
    });

  const retailItem = { productAudience: 'parents', quantity: 1 };
  const kitItem = () => ({ kitId: new mongoose.Types.ObjectId(), kitSchoolId: school._id, quantity: 1 });

  beforeEach(async () => {
    school = await School.create({
      code: `CUS${Math.floor(Math.random() * 1e6)}`,
      name: 'Customer Link School',
      schoolRefNo: `CUS-REF-${Math.floor(Math.random() * 1e6)}`,
      commission: { kitPercent: 10, retailPercent: 2 },
    });
  });

  test('today: the parent login refuses an unknown number, the customer sign-up accepts it', async () => {
    const phone = newPhone();
    await expect(otpService.requestOtp({ phone, purpose: 'login_parent' })).rejects.toMatchObject({
      code: 'ACCOUNT_NOT_FOUND',
    });
    await expect(otpService.requestOtp({ phone, purpose: 'signup_parent' })).resolves.toMatchObject({ sent: true });
  });

  test('a new customer has no school and no child, so the school earns nothing on their orders', async () => {
    const phone = newPhone();
    const session = await signUpAsCustomer(phone, 'Meera');
    const user = await User.findOne({ phone }).lean();

    expect(session).toBeTruthy();
    expect(user.role).toBe('parent');
    expect(user.tenantSchoolId).toBeNull();
    expect(await ChildProfile.countDocuments({ parentUserId: user._id })).toBe(0);

    const [split] = await commissionService.resolveItemsCommission([retailItem], {
      userId: user._id,
      audience: 'parent',
    });
    expect(split.schoolPercent).toBe(0);
    expect(split.schoolId).toBeNull();
  });

  test('after the school adds the child with the same number: same account, linked, and the school earns', async () => {
    const phone = newPhone();
    await signUpAsCustomer(phone, 'Meera');
    const before = await User.findOne({ phone }).lean();

    const student = await makeStudent();
    await studentService.linkParentByPhone(
      school._id,
      student,
      { parentPhone: phone, name: student.name },
      undefined
    );

    // Same account, not a second one
    expect(await User.countDocuments({ phone })).toBe(1);
    const after = await User.findOne({ phone }).lean();
    expect(String(after._id)).toBe(String(before._id));
    expect(String(after.tenantSchoolId)).toBe(String(school._id));

    // Child is linked to the school
    const children = await ChildProfile.find({ parentUserId: after._id }).lean();
    expect(children).toHaveLength(1);
    expect(String(children[0].schoolId)).toBe(String(school._id));
    expect(String(children[0].studentId)).toBe(String(student._id));

    // Commission split now includes the school's share, with the school's own rates
    const [retail] = await commissionService.resolveItemsCommission([retailItem], {
      userId: after._id,
      audience: 'parent',
    });
    expect(retail.schoolPercent).toBe(2);
    expect(String(retail.schoolId)).toBe(String(school._id));

    const [kit] = await commissionService.resolveItemsCommission([kitItem()], {
      userId: after._id,
      audience: 'parent',
    });
    expect(kit.schoolPercent).toBe(10);
    expect(String(kit.schoolId)).toBe(String(school._id));
  });

  test('linking the same child twice does not create a duplicate child', async () => {
    const phone = newPhone();
    await signUpAsCustomer(phone, 'Meera');
    const student = await makeStudent();
    const payload = { parentPhone: phone, name: student.name };

    await studentService.linkParentByPhone(school._id, student, payload, undefined);
    await studentService.linkParentByPhone(school._id, student, payload, undefined);

    const user = await User.findOne({ phone }).lean();
    expect(await ChildProfile.countDocuments({ parentUserId: user._id })).toBe(1);
  });

  test('a number that belongs to a teacher can be neither a customer nor linked as a parent', async () => {
    const phone = newPhone();
    await User.create({
      refId: generateUserRefId('TCH'),
      role: 'teacher',
      status: 'active',
      name: 'Some Teacher',
      phone,
      tenantSchoolId: school._id,
    });

    await expect(signUpAsCustomer(phone, 'X')).rejects.toMatchObject({ code: 'PHONE_NOT_CUSTOMER' });

    const student = await makeStudent();
    await expect(
      studentService.linkParentByPhone(school._id, student, { parentPhone: phone, name: student.name }, undefined)
    ).rejects.toMatchObject({ code: 'PHONE_NOT_PARENT' });
  });
});
