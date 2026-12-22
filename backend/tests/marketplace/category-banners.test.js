// Category page banners: an admin picks a category (Stationary, Books...) for a banner and
// only that category's page shows it. A banner with no category shows on every category page.
let mockSeq = 0;
jest.mock('uuid', () => ({
  v4: jest.fn(() => `00000000-0000-4000-8000-${String((mockSeq += 1)).padStart(12, '0')}`),
}));

const request = require('supertest');
const { createApp } = require('../../src/app');
const { createAdminUser, authHeaderFor } = require('../vendor/helpers');
const taxonomyService = require('../../src/modules/marketplace/services/taxonomy.service');
const Attachment = require('../../src/database/models/Attachment');

describe('category page banners', () => {
  const app = createApp();
  let admin;
  let adminAuth;
  let stationery;
  let books;
  let image;

  const bannerBody = (extra = {}) => {
    const now = new Date();
    const until = new Date(now);
    until.setFullYear(until.getFullYear() + 1);
    return {
      title: 'promo',
      imageId: String(image._id),
      targetAudience: 'parent',
      position: 'category_top',
      displayOrder: 0,
      validFrom: now.toISOString(),
      validUntil: until.toISOString(),
      status: 'active',
      ...extra,
    };
  };

  const create = async (extra) => {
    const res = await request(app).post('/api/v1/admin/cms/banners').set('Authorization', adminAuth).send(bannerBody(extra));
    expect(res.status).toBe(201);
    return res.body.data.banner;
  };

  // Titles shown on a category page, the way the website asks for them
  const titlesFor = async (headerId) => {
    const qs = headerId ? `&headerId=${headerId}` : '';
    const res = await request(app).get(`/api/v1/catalog/banners?position=category_top&audience=parent${qs}`);
    expect(res.status).toBe(200);
    return (res.body.data.banners || res.body.data).map((b) => b.title).sort();
  };

  beforeEach(async () => {
    admin = await createAdminUser();
    adminAuth = await authHeaderFor(admin);
    stationery = await taxonomyService.createHeaderCategory({ name: 'Stationery' });
    books = await taxonomyService.createHeaderCategory({ name: 'Books' });
    image = await Attachment.create({
      ownerUserId: admin._id,
      purpose: 'banner_image',
      storageKey: '/uploads/cat.png',
      mime: 'image/png',
      sizeBytes: 100,
    });
  });

  test('a banner made for Stationery shows only on the Stationery page', async () => {
    await create({ title: 'pens-sale', headerCategoryId: String(stationery._id) });

    expect(await titlesFor(stationery._id)).toEqual(['pens-sale']);
    expect(await titlesFor(books._id)).toEqual([]);
  });

  test('each category gets its own banner', async () => {
    await create({ title: 'pens-sale', headerCategoryId: String(stationery._id) });
    await create({ title: 'book-fair', headerCategoryId: String(books._id) });

    expect(await titlesFor(stationery._id)).toEqual(['pens-sale']);
    expect(await titlesFor(books._id)).toEqual(['book-fair']);
  });

  test('a banner with no category shows on every category page, next to that page\'s own banner', async () => {
    await create({ title: 'everywhere' });
    await create({ title: 'pens-sale', headerCategoryId: String(stationery._id) });

    expect(await titlesFor(stationery._id)).toEqual(['everywhere', 'pens-sale']);
    expect(await titlesFor(books._id)).toEqual(['everywhere']);
  });

  test('asking without a category never leaks category-specific banners', async () => {
    await create({ title: 'everywhere' });
    await create({ title: 'pens-sale', headerCategoryId: String(stationery._id) });

    expect(await titlesFor(undefined)).toEqual(['everywhere']);
  });

  test('category banners never appear in the home page banners', async () => {
    await create({ title: 'pens-sale', headerCategoryId: String(stationery._id) });
    const res = await request(app).get('/api/v1/catalog/banners?position=home_top&audience=parent');
    expect((res.body.data.banners || res.body.data)).toEqual([]);
  });

  test('inactive and school-only banners are not shown on the page', async () => {
    await create({ title: 'off', headerCategoryId: String(stationery._id), status: 'inactive' });
    await create({ title: 'schools', headerCategoryId: String(stationery._id), targetAudience: 'school' });
    await create({ title: 'live', headerCategoryId: String(stationery._id) });

    expect(await titlesFor(stationery._id)).toEqual(['live']);
  });

  test('the public API reports which category a banner belongs to', async () => {
    await create({ title: 'pens-sale', headerCategoryId: String(stationery._id) });
    const res = await request(app).get(`/api/v1/catalog/banners?position=category_top&headerId=${stationery._id}`);
    const [banner] = res.body.data.banners || res.body.data;
    expect(String(banner.headerCategoryId)).toBe(String(stationery._id));
    expect(banner.imageUrl).toBe('/uploads/cat.png');
  });

  test('an admin can change a banner to another category, or to "all categories"', async () => {
    const banner = await create({ title: 'movable', headerCategoryId: String(stationery._id) });

    let res = await request(app).patch(`/api/v1/admin/cms/banners/${banner._id}`).set('Authorization', adminAuth)
      .send({ headerCategoryId: String(books._id) });
    expect(res.status).toBe(200);
    expect(await titlesFor(stationery._id)).toEqual([]);
    expect(await titlesFor(books._id)).toEqual(['movable']);

    res = await request(app).patch(`/api/v1/admin/cms/banners/${banner._id}`).set('Authorization', adminAuth)
      .send({ headerCategoryId: null });
    expect(res.status).toBe(200);
    expect(await titlesFor(stationery._id)).toEqual(['movable']);
    expect(await titlesFor(books._id)).toEqual(['movable']);
  });

  test('a bad category id is rejected', async () => {
    const res = await request(app).post('/api/v1/admin/cms/banners').set('Authorization', adminAuth)
      .send(bannerBody({ headerCategoryId: 'not-an-id' }));
    expect(res.status).toBe(400);

    const list = await request(app).get('/api/v1/catalog/banners?position=category_top&headerId=nope');
    expect(list.status).toBe(400);
  });
});
