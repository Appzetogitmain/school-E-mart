const User = require('../../../database/models/User');
const School = require('../../../database/models/School');
const VendorProfile = require('../../../database/models/VendorProfile');
const Order = require('../../../database/models/Order');
const VendorLedger = require('../../../database/models/VendorLedger');
const PlatformLedger = require('../../../database/models/PlatformLedger');
// Same rule as ledger.repository computeBalance: rows that do not move the balance.
const NON_BALANCE_FILTER = { $nor: [{ affectsBalance: false }, { transactionType: 'commission_deduction' }] };
const Product = require('../../../database/models/Product');
const ReturnRequest = require('../../../database/models/ReturnRequest');
const { executePaginatedQuery } = require('../../../repositories/query');
const { escapeRegex } = require('../../../utils/string');

const activeFilter = { 'softDelete.isDeleted': { $ne: true } };

const buildDateFilter = (query, field = 'audit.createdAt') => {
  if (!query.from && !query.to) return {};
  const filter = {};
  filter[field] = {};
  if (query.from) filter[field].$gte = new Date(query.from);
  if (query.to) filter[field].$lte = new Date(query.to);
  return filter;
};

const buildExportMeta = (query, reportType) => ({
  reportType,
  generatedAt: new Date().toISOString(),
  dateRange: { from: query.from || null, to: query.to || null },
  filters: {
    search: query.search || query.q || null,
    status: query.status || null,
    role: query.role || null,
    sort: query.sort || null,
  },
  format: 'json',
});

const reportsService = {
  async getUserReport(query) {
    const filter = { ...activeFilter, ...buildDateFilter(query) };
    if (query.role) filter.role = query.role;
    if (query.status) filter.status = query.status;
    if (query.search || query.q) {
      const term = query.search || query.q;
      filter.$or = [
        { name: { $regex: escapeRegex(term), $options: 'i' } },
        { email: { $regex: escapeRegex(term), $options: 'i' } },
        { refId: { $regex: escapeRegex(term), $options: 'i' } },
      ];
    }
    const result = await executePaginatedQuery(User, filter, query, {
      defaultSort: '-audit.createdAt',
    });
    return { ...result, exportMeta: buildExportMeta(query, 'users') };
  },

  async getVendorReport(query) {
    const filter = { ...activeFilter, ...buildDateFilter(query) };
    if (query.approvalStatus) filter.approvalStatus = query.approvalStatus;
    if (query.search || query.q) {
      const term = query.search || query.q;
      filter.$or = [
        { storeName: { $regex: escapeRegex(term), $options: 'i' } },
        { storeSlug: { $regex: escapeRegex(term), $options: 'i' } },
      ];
    }
    const result = await executePaginatedQuery(VendorProfile, filter, query, {
      defaultSort: '-audit.createdAt',
    });
    return { ...result, exportMeta: buildExportMeta(query, 'vendors') };
  },

  async getSchoolReport(query) {
    const filter = { ...activeFilter, ...buildDateFilter(query) };
    if (query.partnerStatus) filter.partnerStatus = query.partnerStatus;
    if (query.search || query.q) {
      const term = query.search || query.q;
      filter.$or = [
        { name: { $regex: escapeRegex(term), $options: 'i' } },
        { code: { $regex: escapeRegex(term), $options: 'i' } },
      ];
    }
    const result = await executePaginatedQuery(School, filter, query, {
      defaultSort: '-audit.createdAt',
    });
    return { ...result, exportMeta: buildExportMeta(query, 'schools') };
  },

  async getOrderReport(query) {
    const filter = { ...activeFilter, ...buildDateFilter(query) };
    if (query.orderStatus) filter.orderStatus = query.orderStatus;
    if (query.paymentStatus) filter.paymentStatus = query.paymentStatus;
    if (query.search || query.q) {
      filter.orderNumber = { $regex: escapeRegex(query.search || query.q), $options: 'i' };
    }
    const result = await executePaginatedQuery(Order, filter, query, {
      defaultSort: '-audit.createdAt',
    });
    return { ...result, exportMeta: buildExportMeta(query, 'orders') };
  },

  async getSalesReport(query) {
    const filter = {
      ...activeFilter,
      ...buildDateFilter(query),
      orderStatus: 'delivered',
    };
    const result = await executePaginatedQuery(Order, filter, query, {
      defaultSort: '-audit.createdAt',
    });
    const totalRevenuePaise = result.data.reduce((sum, o) => sum + (o.totalPaise || 0), 0);
    return {
      ...result,
      summary: { totalRevenuePaise, orderCount: result.data.length },
      exportMeta: buildExportMeta(query, 'sales'),
    };
  },

  async getRefundReport(query) {
    const filter = { ...activeFilter, ...buildDateFilter(query) };
    if (query.status) filter.status = query.status;
    const result = await executePaginatedQuery(ReturnRequest, filter, query, {
      defaultSort: '-audit.createdAt',
    });
    return { ...result, exportMeta: buildExportMeta(query, 'refunds') };
  },

  async getReturnReport(query) {
    const filter = { ...activeFilter, ...buildDateFilter(query) };
    if (query.status) filter.status = query.status;
    const result = await executePaginatedQuery(ReturnRequest, filter, query, {
      defaultSort: '-audit.createdAt',
    });
    return { ...result, exportMeta: buildExportMeta(query, 'returns') };
  },

  async getInventoryReport(query) {
    const filter = { ...activeFilter, ...buildDateFilter(query) };
    if (query.approvalStatus) filter.approvalStatus = query.approvalStatus;
    if (query.search || query.q) {
      const term = query.search || query.q;
      filter.$or = [{ name: { $regex: escapeRegex(term), $options: 'i' } }, { sku: { $regex: escapeRegex(term), $options: 'i' } }];
    }
    const result = await executePaginatedQuery(Product, filter, query, {
      defaultSort: '-audit.updatedAt',
    });
    const lowStock = result.data.filter((p) => p.stock <= (p.lowStockThreshold || 0)).length;
    return {
      ...result,
      summary: { lowStockCount: lowStock },
      exportMeta: buildExportMeta(query, 'inventory'),
    };
  },

  async getComprehensiveCommissionReport(query) {
    const term = (query.search || query.q || '').trim();
    const searchRegex = term ? new RegExp(term, 'i') : null;

    // 1. Fetch live Schools
    const schools = await School.find({ ...activeFilter }).lean();

    // 2. Fetch live Vendors
    const vendors = await VendorProfile.find({ ...activeFilter }).lean();

    // Optional date range (from/to as YYYY-MM-DD; `to` is inclusive)
    const orderMatch = {
      'softDelete.isDeleted': { $ne: true },
      orderStatus: { $ne: 'cancelled' },
    };
    const fromDate = query.from ? new Date(query.from) : null;
    const toDate = query.to ? new Date(query.to) : null;
    if (toDate && !Number.isNaN(toDate.getTime())) toDate.setUTCHours(23, 59, 59, 999);
    const createdAtRange = {};
    if (fromDate && !Number.isNaN(fromDate.getTime())) createdAtRange.$gte = fromDate;
    if (toDate && !Number.isNaN(toDate.getTime())) createdAtRange.$lte = toDate;
    if (Object.keys(createdAtRange).length) orderMatch.createdAt = createdAtRange;

    // 3. Aggregate all non-cancelled orders for overall commission calculation
    const allOrderItems = await Order.aggregate([
      { $match: orderMatch },
      {
        $lookup: {
          from: 'users',
          localField: 'userId',
          foreignField: '_id',
          as: 'buyerUser',
        },
      },
      { $unwind: '$items' },
      {
        $project: {
          orderNumber: 1,
          audience: 1,
          createdAt: 1,
          vendorId: '$items.vendorId',
          schoolId: {
            $ifNull: [
              '$items.schoolId',
              '$schoolId',
              { $arrayElemAt: ['$buyerUser.schoolId', 0] },
              { $arrayElemAt: ['$buyerUser.studentDetails.schoolId', 0] },
            ],
          },
          isKit: { $cond: [{ $ifNull: ['$items.kitId', false] }, true, false] },
          subtotalPaise: {
            $ifNull: [
              '$items.subtotalPaise',
              { $multiply: ['$items.pricePaise', '$items.quantity'] },
            ],
          },
          adminPercent: { $ifNull: ['$items.commission.adminPercent', 10] },
          schoolPercent: '$items.commission.schoolPercent',
        },
      },
    ]);

    const schoolMap = new Map(schools.map((s) => [String(s._id), s]));

    let totalGrossSalesPaise = 0;
    let totalAdminCommissionPaise = 0;
    let totalSchoolCommissionPaise = 0;
    let totalVendorPayoutPaise = 0;
    const orderNumbersSet = new Set();

    const schoolStatsMap = new Map();

    const channelStats = {
      kits: { salesPaise: 0, adminPaise: 0, schoolPaise: 0, vendorPaise: 0 },
      retail: { salesPaise: 0, adminPaise: 0, schoolPaise: 0, vendorPaise: 0 },
    };

    const parseNum = (val, defaultVal = 0) => {
      if (val === null || val === undefined) return defaultVal;
      if (typeof val === 'object' && val.$numberDecimal !== undefined) {
        val = val.$numberDecimal;
      }
      const n = Number(val);
      return Number.isFinite(n) ? n : defaultVal;
    };

    for (const item of allOrderItems) {
      const subtotal = parseNum(item.subtotalPaise, 0);
      const adminP = parseNum(item.adminPercent, 10);
      
      let schoolP = item.schoolPercent !== undefined && item.schoolPercent !== null 
        ? parseNum(item.schoolPercent, null) 
        : null;

      if (schoolP === null) {
        if (item.schoolId) {
          const sDoc = schoolMap.get(String(item.schoolId));
          if (sDoc) {
            schoolP = item.isKit
              ? parseNum(sDoc.commission?.kitPercent, 5)
              : parseNum(sDoc.commission?.retailPercent, 2);
          } else {
            schoolP = item.isKit ? 5 : 2;
          }
        } else {
          schoolP = 0;
        }
      }

      const vendorP = Math.max(0, 100 - adminP - schoolP);

      const adminAmt = Math.round((subtotal * adminP) / 100);
      const schoolAmt = Math.round((subtotal * schoolP) / 100);
      const vendorAmt = Math.round((subtotal * vendorP) / 100);

      totalGrossSalesPaise += subtotal;
      totalAdminCommissionPaise += adminAmt;
      totalSchoolCommissionPaise += schoolAmt;
      totalVendorPayoutPaise += vendorAmt;
      if (item.orderNumber) orderNumbersSet.add(item.orderNumber);

      if (item.isKit) {
        channelStats.kits.salesPaise += subtotal;
        channelStats.kits.adminPaise += adminAmt;
        channelStats.kits.schoolPaise += schoolAmt;
        channelStats.kits.vendorPaise += vendorAmt;
      } else {
        channelStats.retail.salesPaise += subtotal;
        channelStats.retail.adminPaise += adminAmt;
        channelStats.retail.schoolPaise += schoolAmt;
        channelStats.retail.vendorPaise += vendorAmt;
      }

      // School accumulator
      if (item.schoolId) {
        const sid = String(item.schoolId);
        if (!schoolStatsMap.has(sid)) {
          schoolStatsMap.set(sid, { orderNumbers: new Set(), salesPaise: 0, adminPaise: 0, schoolPaise: 0, orderLines: [] });
        }
        const sStat = schoolStatsMap.get(sid);
        if (item.orderNumber) sStat.orderNumbers.add(item.orderNumber);
        sStat.salesPaise += subtotal;
        sStat.adminPaise += adminAmt;
        sStat.schoolPaise += schoolAmt;
        sStat.orderLines.push({
          orderNumber: item.orderNumber || '—',
          date: item.createdAt || null,
          channel: item.isKit ? 'Kit' : 'Retail',
          schoolPercent: schoolP,
          salesPaise: subtotal,
          schoolPaise: schoolAmt,
        });
      }
    }

    // Process Schools List
    let enrichedSchools = schools.map((s) => {
      const sid = String(s._id);
      const st = schoolStatsMap.get(sid) || { orderNumbers: new Set(), salesPaise: 0, adminPaise: 0, schoolPaise: 0, orderLines: [] };
      const orders = [...st.orderLines]
        .sort((a, b) => new Date(b.date || 0) - new Date(a.date || 0))
        .slice(0, 200)
        .map((l) => ({
          orderNumber: l.orderNumber,
          date: l.date,
          channel: l.channel,
          schoolPercent: l.schoolPercent,
          salesRupees: (l.salesPaise / 100).toFixed(2),
          schoolCommissionRupees: (l.schoolPaise / 100).toFixed(2),
        }));
      return {
        _id: s._id,
        id: s._id,
        name: s.name,
        code: s.code,
        logo: s.logoUrl || s.logo?.url || '',
        city: s.contact?.city || s.address?.city || '',
        state: s.contact?.state || s.address?.state || '',
        partnerStatus: s.partnerStatus || 'active',
        commissionConfig: {
          retailPercent: parseNum(s.commission?.retailPercent, 0),
          kitPercent: parseNum(s.commission?.kitPercent, 0),
        },
        metrics: {
          ordersCount: st.orderNumbers.size,
          salesRupees: (st.salesPaise / 100).toFixed(2),
          adminCommissionRupees: (st.adminPaise / 100).toFixed(2),
          schoolCommissionRupees: (st.schoolPaise / 100).toFixed(2),
        },
        orders,
      };
    });

    if (searchRegex) {
      enrichedSchools = enrichedSchools.filter(
        (s) => searchRegex.test(s.name) || searchRegex.test(s.code) || searchRegex.test(s.city)
      );
    }

    // Vendor figures come from the same ledger the vendor panel reads, so both
    // panels agree: only delivered + paid orders, net of commission, minus payouts.
    // The date range limits earned / paid-out; the available balance is always all-time.
    const vendorObjectIds = vendors.map((v) => v._id);
    const ledgerDateMatch = {};
    if (Object.keys(createdAtRange).length) ledgerDateMatch['audit.createdAt'] = createdAtRange;

    const [periodRows, balanceRows, platformRows] = await Promise.all([
      VendorLedger.aggregate([
        {
          $match: {
            vendorId: { $in: vendorObjectIds },
            transactionType: { $in: ['order_credit', 'commission_deduction', 'payout_debit'] },
            ...ledgerDateMatch,
          },
        },
        {
          $group: {
            _id: { vendorId: '$vendorId', type: '$transactionType' },
            total: { $sum: '$amountPaise' },
            count: { $sum: 1 },
          },
        },
      ]),
      VendorLedger.aggregate([
        { $match: { vendorId: { $in: vendorObjectIds }, ...NON_BALANCE_FILTER } },
        { $group: { _id: '$vendorId', total: { $sum: '$amountPaise' } } },
      ]),
      PlatformLedger.aggregate([
        {
          $match: {
            transactionType: 'commission_credit',
            'source.vendorId': { $in: vendorObjectIds },
            ...ledgerDateMatch,
          },
        },
        { $group: { _id: '$source.vendorId', total: { $sum: '$amountPaise' } } },
      ]),
    ]);

    const vendorLedgerMap = new Map();
    const vendorSlot = (id) => {
      const key = String(id);
      if (!vendorLedgerMap.has(key)) {
        vendorLedgerMap.set(key, { earned: 0, commission: 0, paidOut: 0, orders: 0, balance: 0, admin: 0 });
      }
      return vendorLedgerMap.get(key);
    };
    for (const r of periodRows) {
      const slot = vendorSlot(r._id.vendorId);
      if (r._id.type === 'order_credit') { slot.earned = r.total; slot.orders = r.count; }
      if (r._id.type === 'commission_deduction') slot.commission = Math.abs(r.total);
      if (r._id.type === 'payout_debit') slot.paidOut = Math.abs(r.total);
    }
    for (const r of balanceRows) vendorSlot(r._id).balance = r.total;
    for (const r of platformRows) vendorSlot(r._id).admin = r.total;

    // Process Vendors List
    let enrichedVendors = vendors.map((v) => {
      const vl = vendorLedgerMap.get(String(v._id)) || { earned: 0, commission: 0, paidOut: 0, orders: 0, balance: 0, admin: 0 };
      const vt = {
        orderCount: vl.orders,
        salesPaise: vl.earned + vl.commission,
        adminPaise: vl.admin,
        vendorPaise: vl.earned,
      };
      return {
        _id: v._id,
        id: v._id,
        storeName: v.storeName || 'Vendor Store',
        storeSlug: v.storeSlug || '',
        logo: v.storeLogoUrl || v.logoUrl || '',
        approvalStatus: v.approvalStatus || 'approved',
        commissionConfig: {
          commissionPercent: parseNum(v.commissionPercent, 10),
        },
        metrics: {
          ordersCount: vt.orderCount,
          salesRupees: (vt.salesPaise / 100).toFixed(2),
          adminCommissionRupees: (vt.adminPaise / 100).toFixed(2),
          vendorNetPayoutRupees: (vt.vendorPaise / 100).toFixed(2),
          totalEarnedRupees: (vl.earned / 100).toFixed(2),
          paidOutRupees: (vl.paidOut / 100).toFixed(2),
          availableBalanceRupees: (vl.balance / 100).toFixed(2),
        },
      };
    });

    if (searchRegex) {
      enrichedVendors = enrichedVendors.filter(
        (v) => searchRegex.test(v.storeName) || searchRegex.test(v.storeSlug)
      );
    }

    const effectiveAdminP = totalGrossSalesPaise > 0 ? ((totalAdminCommissionPaise / totalGrossSalesPaise) * 100).toFixed(1) : '10.0';
    const effectiveSchoolP = totalGrossSalesPaise > 0 ? ((totalSchoolCommissionPaise / totalGrossSalesPaise) * 100).toFixed(1) : '0.0';
    const effectiveVendorP = totalGrossSalesPaise > 0 ? ((totalVendorPayoutPaise / totalGrossSalesPaise) * 100).toFixed(1) : '90.0';

    return {
      overview: {
        totalGrossSalesRupees: (totalGrossSalesPaise / 100).toFixed(2),
        adminCommissionRupees: (totalAdminCommissionPaise / 100).toFixed(2),
        schoolCommissionRupees: (totalSchoolCommissionPaise / 100).toFixed(2),
        vendorPayoutRupees: (totalVendorPayoutPaise / 100).toFixed(2),
        totalOrdersCount: orderNumbersSet.size,
        totalSchoolsCount: schools.length,
        totalVendorsCount: vendors.length,
        effectiveSplit: {
          adminPercent: effectiveAdminP,
          schoolPercent: effectiveSchoolP,
          vendorPercent: effectiveVendorP,
        },
      },
      channelBreakdown: {
        kits: {
          salesRupees: (channelStats.kits.salesPaise / 100).toFixed(2),
          adminCommissionRupees: (channelStats.kits.adminPaise / 100).toFixed(2),
          schoolCommissionRupees: (channelStats.kits.schoolPaise / 100).toFixed(2),
          vendorPayoutRupees: (channelStats.kits.vendorPaise / 100).toFixed(2),
        },
        retail: {
          salesRupees: (channelStats.retail.salesPaise / 100).toFixed(2),
          adminCommissionRupees: (channelStats.retail.adminPaise / 100).toFixed(2),
          schoolCommissionRupees: (channelStats.retail.schoolPaise / 100).toFixed(2),
          vendorPayoutRupees: (channelStats.retail.vendorPaise / 100).toFixed(2),
        },
      },
      schools: enrichedSchools,
      vendors: enrichedVendors,
      exportMeta: buildExportMeta(query, 'comprehensive_commissions'),
    };
  },
};

module.exports = reportsService;
