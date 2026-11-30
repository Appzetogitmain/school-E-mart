const VendorLedger = require('../../src/database/models/VendorLedger');
const PlatformLedger = require('../../src/database/models/PlatformLedger');
const reportsService = require('../../src/modules/admin/services/reports.service');
const settlementService = require('../../src/modules/vendor/services/settlement.service');
const { createVendorUser } = require('../vendor/helpers');

const ref = () => ({ kind: 'Order', id: new (require('mongoose').Types.ObjectId)() });

describe('super admin vendor commission report vs vendor ledger', () => {
  test('available balance, earned and paid-out match what the vendor panel shows', async () => {
    const { profile } = await createVendorUser({ storeName: 'Ledger Match Store' });
    const vendorId = profile._id;

    // Order 1: gross 10000, 10% admin -> vendor credited 9000
    await VendorLedger.create({ vendorId, transactionType: 'order_credit', amountPaise: 9000, balancePaise: 9000, reference: ref() });
    await VendorLedger.create({ vendorId, transactionType: 'commission_deduction', amountPaise: -1000, affectsBalance: false, balancePaise: 9000, reference: ref() });
    await PlatformLedger.create({ transactionType: 'commission_credit', amountPaise: 1000, reference: ref(), source: { vendorId } });
    // Order 2: gross 20000, 10% admin -> vendor credited 18000
    await VendorLedger.create({ vendorId, transactionType: 'order_credit', amountPaise: 18000, balancePaise: 27000, reference: ref() });
    await VendorLedger.create({ vendorId, transactionType: 'commission_deduction', amountPaise: -2000, affectsBalance: false, balancePaise: 27000, reference: ref() });
    await PlatformLedger.create({ transactionType: 'commission_credit', amountPaise: 2000, reference: ref(), source: { vendorId } });
    // Withdrawal of 10000
    await VendorLedger.create({ vendorId, transactionType: 'payout_debit', amountPaise: -10000, balancePaise: 17000, reference: ref() });

    const report = await reportsService.getComprehensiveCommissionReport({});
    const row = report.vendors.find((v) => String(v._id) === String(vendorId));
    const vendorPanel = await settlementService.getEarningsSummary(vendorId);

    // Same number the vendor sees as "Available Balance"
    expect(row.metrics.availableBalanceRupees).toBe((vendorPanel.availableBalancePaise / 100).toFixed(2));
    expect(row.metrics.availableBalanceRupees).toBe('170.00');
    expect(row.metrics.totalEarnedRupees).toBe('270.00');
    expect(row.metrics.paidOutRupees).toBe('100.00');
    expect(row.metrics.adminCommissionRupees).toBe('30.00');
    expect(row.metrics.salesRupees).toBe('300.00');
    expect(row.metrics.ordersCount).toBe(2);
  });

  test('a vendor with no settled orders shows zeros, not undelivered order totals', async () => {
    const { profile } = await createVendorUser({ storeName: 'Empty Store' });
    const report = await reportsService.getComprehensiveCommissionReport({});
    const row = report.vendors.find((v) => String(v._id) === String(profile._id));
    expect(row.metrics.availableBalanceRupees).toBe('0.00');
    expect(row.metrics.totalEarnedRupees).toBe('0.00');
  });
});
