import React, { useEffect, useState } from 'react';
import { listPublicBanners } from '../../services/catalogApi';
import { toAbsoluteUrl } from '../../utils/url';

/**
 * Banners at the top of a website category page (Stationary, Books...).
 * Shows the banners an admin made for this category plus the ones made for every
 * category. Renders nothing when there are none, so the page looks the same as before.
 */
const CategoryBanners = ({ headerId }) => {
  const [banners, setBanners] = useState([]);
  const [active, setActive] = useState(0);

  useEffect(() => {
    let cancelled = false;

    const load = async () => {
      try {
        const params = { position: 'category_top', audience: 'parent', limit: 10 };
        if (headerId) params.headerId = headerId;
        const { data } = await listPublicBanners(params);
        if (cancelled) return;
        setBanners(
          (Array.isArray(data) ? data : [])
            .filter((b) => b.isActive !== false)
            .map((b) => ({
              id: b._id || b.id,
              title: b.title || 'Promotion',
              image: toAbsoluteUrl(b.imageUrl || b.image),
              link: b.linkUrl || b.targetUrl || b.link || '',
            }))
            .filter((b) => b.image)
        );
        setActive(0);
      } catch {
        if (!cancelled) setBanners([]);
      }
    };

    load();
    return () => {
      cancelled = true;
    };
  }, [headerId]);

  useEffect(() => {
    if (banners.length <= 1) return undefined;
    const timer = setInterval(() => setActive((prev) => (prev + 1) % banners.length), 5000);
    return () => clearInterval(timer);
  }, [banners.length]);

  // A banner whose image file is missing is dropped instead of showing a broken picture
  const dropBanner = (id) => setBanners((prev) => prev.filter((b) => b.id !== id));

  if (banners.length === 0) return null;

  const current = banners[Math.min(active, banners.length - 1)];

  return (
    <section
      data-testid="category-banners"
      className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-8"
      aria-label="Promotions"
    >
      <div className="relative w-full aspect-[16/6] sm:aspect-[4/1] overflow-hidden rounded-3xl border border-gray-100 shadow-sm bg-gray-50">
        {banners.map((banner) => {
          const isCurrent = banner.id === current.id;
          const image = (
            <img
              src={banner.image}
              alt={banner.title}
              onError={() => dropBanner(banner.id)}
              className="w-full h-full object-cover"
            />
          );
          return (
            <div
              key={banner.id}
              data-testid="category-banner"
              aria-hidden={!isCurrent}
              className={`absolute inset-0 transition-opacity duration-700 ${isCurrent ? 'opacity-100 z-10' : 'opacity-0 z-0 pointer-events-none'}`}
            >
              {banner.link ? (
                <a href={banner.link} className="block w-full h-full" tabIndex={isCurrent ? 0 : -1}>
                  {image}
                </a>
              ) : (
                image
              )}
            </div>
          );
        })}

        {banners.length > 1 && (
          <div className="absolute bottom-3 left-0 right-0 z-20 flex justify-center gap-2">
            {banners.map((banner, idx) => (
              <button
                key={banner.id}
                type="button"
                aria-label={`Show banner ${idx + 1}`}
                onClick={() => setActive(idx)}
                className={`h-1.5 rounded-full transition-all duration-500 ${banner.id === current.id ? 'w-8 bg-primary' : 'w-2 bg-black/25 hover:bg-black/40'}`}
              />
            ))}
          </div>
        )}
      </div>
    </section>
  );
};

export default CategoryBanners;
