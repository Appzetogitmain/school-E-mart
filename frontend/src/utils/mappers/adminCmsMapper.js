import { toAbsoluteUrl } from '../url';

export const mapFaqForAdmin = (faq) => ({
  id: faq?._id?.toString?.() || faq?.id,
  mongoId: faq?._id?.toString?.() || faq?.id,
  question: faq?.question || '',
  answer: faq?.answer || '',
  category: faq?.category || 'General',
  status: faq?.status || 'active',
  raw: faq,
});

export const mapBannerForAdmin = (banner) => {
  const imageUrl = toAbsoluteUrl(
    banner?.imageUrl ||
      (typeof banner?.imageId === 'object' ? banner.imageId?.storageKey : null) ||
      null
  );

  return {
    id: banner?._id?.toString?.() || banner?.id,
    mongoId: banner?._id?.toString?.() || banner?.id,
    slug: banner?.title?.toLowerCase?.().replace(/\s+/g, '_') || 'banner',
    category: banner?.position || 'home_top',
    audience: banner?.targetAudience || 'all',
    // Category page this banner belongs to ('' = every category page); only used by category_top
    headerCategoryId:
      (typeof banner?.headerCategoryId === 'object' && banner.headerCategoryId
        ? banner.headerCategoryId._id || banner.headerCategoryId.id
        : banner?.headerCategoryId) || '',
    orderRank: banner?.displayOrder ?? 0,
    imageUrl,
    targetUrl: banner?.linkUrl || '',
    status: banner?.status === 'active' ? 'Active' : 'Inactive',
    raw: banner,
  };
};

export const mapBannerPayload = ({
  slug,
  audience,
  position = 'home_top',
  headerCategoryId,
  orderRank,
  targetUrl,
  isActive,
  imageId,
}) => {
  const now = new Date();
  const validUntil = new Date(now);
  validUntil.setFullYear(validUntil.getFullYear() + 1);

  const trimmedUrl = targetUrl?.trim();
  const linkUrl =
    trimmedUrl && trimmedUrl !== '#' && /^https?:\/\//i.test(trimmedUrl) ? trimmedUrl : undefined;

  return {
    title: slug?.trim() || 'promo_banner',
    imageId,
    linkUrl,
    targetAudience: audience || 'all',
    position,
    // Only a category page banner is tied to a category; null clears it when a banner is moved elsewhere
    headerCategoryId: position === 'category_top' && headerCategoryId ? headerCategoryId : null,
    displayOrder: Number.parseInt(orderRank, 10) || 0,
    validFrom: now.toISOString(),
    validUntil: validUntil.toISOString(),
    status: isActive ? 'active' : 'inactive',
  };
};

export const mapSectionForAdmin = (section) => ({
  id: section?._id?.toString?.() || section?.id,
  mongoId: section?._id?.toString?.() || section?.id,
  title: section?.title || 'Section',
  type: section?.type || 'product_carousel',
  orderRank: section?.displayOrder ?? 0,
  status: section?.status === 'active' ? 'Active' : 'Inactive',
  raw: section,
});
