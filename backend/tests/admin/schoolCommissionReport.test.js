const mongoose = require('mongoose');
const SchoolLedger = require('../../src/database/models/SchoolLedger');
const School = require('../../src/database/models/School');
const reportsService = require('../../src/modules/admin/services/reports.service');
const schoolFinanceService = require('../../src/modules/school/services/schoolFinance.service');

const oid = () => new mongoose.Types.ObjectId();

describe('super admin school commission report vs school wallet', () => {
  test('earned, withdrawn and available match the school Digital Wallet', async () => {
    const school = await School.create({
      name: `Ledger Match School ${Date.now()}`,
      code: `LM${Date.now()}`, schoolRefNo: `LM-${Date.now()}`,
      commission: { kitPercent: 10, retailPercent: 2 },
    });
    const schoolId = school._id;

    await SchoolLedger.create({ schoolId, transactionType: 'kit_commission_credit', amountPaise: 150000, balancePaise: 150000, reference: { kind: 'Order', id: oid() }, orderNumber: 'ORD-1', baseAmountPaise: 1500000, commissionPercent: 10 });
    await SchoolLedger.create({ schoolId, transactionType: 'kit_commission_credit', amountPaise: 78190, balancePaise: 228190, reference: { kind: 'Order', id: oid() }, orderNumber: 'ORD-2', baseAmountPaise: 781900, commissionPercent: 10 });
    await SchoolLedger.create({ schoolId, transactionType: 'retail_commission_credit', amountPaise: 12030, balancePaise: 240220, reference: { kind: 'Order', id: oid() }, orderNumber: 'ORD-3', baseAmountPaise: 601500, commissionPercent: 2 });
    await SchoolLedger.create({ schoolId, transactionType: 'payout_debit', amountPaise: -40000, balancePaise: 200220, reference: { kind: 'PayoutRequest', id: oid() } });

    const report = await reportsService.getComprehensiveCommissionReport({});
    const row = report.schools.find((s) => String(s._id) === String(schoolId));
    const wallet = await schoolFinanceService.getEarningsSummary(schoolId);

    // Same numbers the school sees
    expect(row.metrics.totalEarnedRupees).toBe((wallet.totalEarningsPaise / 100).toFixed(2));
    expect(row.metrics.withdrawnRupees).toBe((wallet.totalPayoutsPaise / 100).toFixed(2));
    expect(row.metrics.availableBalanceRupees).toBe((wallet.availableBalancePaise / 100).toFixed(2));
    expect(row.metrics.totalEarnedRupees).toBe('2402.20');
    expect(row.metrics.availableBalanceRupees).toBe('2002.20');
    expect(row.metrics.ordersCount).toBe(3);

    // The "View Orders" breakdown adds up to the total in the table
    const sum = row.orders.reduce((a, o) => a + Number(o.schoolCommissionRupees), 0);
    expect(sum.toFixed(2)).toBe(row.metrics.totalEarnedRupees);

    // The overview card equals the sum of the table
    const tableTotal = report.schools.reduce((a, s) => a + Number(s.metrics.totalEarnedRupees), 0);
    expect(Number(report.overview.schoolCommissionRupees).toFixed(2)).toBe(tableTotal.toFixed(2));
  });

  test('a school with no credited orders shows zeros', async () => {
    const school = await School.create({ name: `Empty School ${Date.now()}`, code: `ES${Date.now()}`, schoolRefNo: `ES-${Date.now()}` });
    const report = await reportsService.getComprehensiveCommissionReport({});
    const row = report.schools.find((s) => String(s._id) === String(school._id));
    expect(row.metrics.totalEarnedRupees).toBe('0.00');
    expect(row.metrics.availableBalanceRupees).toBe('0.00');
    expect(row.orders).toHaveLength(0);
  });
});
