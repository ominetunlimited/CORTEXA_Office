import React, { useEffect, useMemo, useState } from 'react';
import { BrandHorizontalAuto } from '../components/brand';
import { IcSearch, IcArrowLeft, IcCopy, IcShield } from '../components/icons';
import { useStore } from '../lib/store';
import {
  OMINET_EVENT,
  canAccessOminetAdmin,
  loadPublicCatalog,
  type BlogCategory,
  type BlogPost,
} from '../lib/ominet-platform';
import { cx } from '../lib/utils';

const CATEGORIES: ('All' | BlogCategory)[] = [
  'All',
  'Guide',
  'Product Update',
  'Security',
  'Announcement',
  'Case Study',
];

/* Safe, structured renderer for `## Heading` and `- Bullet` prose without raw HTML injection. */
function RichArticleBody({ body }: { body: string }) {
  const blocks = useMemo(() => body.split(/\n{2,}/).map((b) => b.trim()).filter(Boolean), [body]);
  return (
    <div className="space-y-4">
      {blocks.map((block, idx) => {
        if (block.startsWith('## ')) {
          return (
            <h2 key={idx} className="font-editorial font-medium text-[22px] sm:text-[25px] text-ink leading-tight tracking-[-0.025em] pt-3">
              {block.slice(3).trim()}
            </h2>
          );
        }
        const lines = block.split('\n').map((l) => l.trim()).filter(Boolean);
        if (lines.every((l) => l.startsWith('- '))) {
          return (
            <ul key={idx} className="space-y-2 pl-5 list-disc marker:text-pine-600 text-[14.5px] leading-[1.72] text-ink-soft">
              {lines.map((l, li) => {
                const text = l.slice(2).trim();
                const boldMatch = text.match(/^\*\*(.+?)\*\*:\s*(.*)$/);
                return (
                  <li key={li}>
                    {boldMatch ? (
                      <>
                        <strong className="text-ink font-semibold">{boldMatch[1]}:</strong> {boldMatch[2]}
                      </>
                    ) : (
                      text
                    )}
                  </li>
                );
              })}
            </ul>
          );
        }
        return (
          <p key={idx} className="text-[14.5px] sm:text-[15px] leading-[1.78] text-ink-soft">
            {lines.join(' ')}
          </p>
        );
      })}
    </div>
  );
}

export function BlogView({
  publicMode = false,
  onHome,
  onSignIn,
  onGetStarted,
}: {
  publicMode?: boolean;
  onHome?: () => void;
  onSignIn?: () => void;
  onGetStarted?: () => void;
}) {
  const { me, nav, toast } = useStore();
  const [catalog, setCatalog] = useState(() => loadPublicCatalog());
  const [category, setCategory] = useState<'All' | BlogCategory>('All');
  const [q, setQ] = useState('');
  const [selectedSlug, setSelectedSlug] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    return new URLSearchParams(window.location.search).get('post');
  });

  useEffect(() => {
    const sync = () => setCatalog(loadPublicCatalog());
    window.addEventListener(OMINET_EVENT, sync);
    return () => window.removeEventListener(OMINET_EVENT, sync);
  }, []);

  const posts = catalog.blog;
  const canEdit = canAccessOminetAdmin(me?.email);

  const selectedPost = useMemo<BlogPost | null>(
    () => (selectedSlug ? posts.find((p) => p.slug === selectedSlug || p.id === selectedSlug) ?? null : null),
    [posts, selectedSlug],
  );

  const filtered = useMemo(() => {
    const qq = q.trim().toLowerCase();
    return posts.filter((p) => {
      if (category !== 'All' && p.category !== category) return false;
      if (!qq) return true;
      return [p.title, p.excerpt, p.body, p.category, p.author].some((v) => v.toLowerCase().includes(qq));
    });
  }, [posts, category, q]);

  const featured = !selectedPost && !q.trim() && category === 'All'
    ? (filtered.find((p) => p.featured) ?? filtered[0] ?? null)
    : null;
  const gridPosts = featured ? filtered.filter((p) => p.id !== featured.id) : filtered;

  const openPost = (post: BlogPost) => {
    setSelectedSlug(post.slug);
    try {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch { /* ignore */ }
  };

  const copyPostLink = async (post: BlogPost) => {
    const url = `${window.location.origin}/blog?post=${encodeURIComponent(post.slug)}`;
    try {
      await navigator.clipboard.writeText(url);
      toast('Article link copied', 'success');
    } catch {
      toast('Could not copy link', 'error');
    }
  };

  const selectedIndex = selectedPost ? posts.findIndex((p) => p.id === selectedPost.id) : -1;
  const prevPost = selectedIndex > 0 ? posts[selectedIndex - 1] : null;
  const nextPost = selectedIndex >= 0 && selectedIndex < posts.length - 1 ? posts[selectedIndex + 1] : null;

  return (
    <div className={cx('min-h-screen bg-paper text-ink', !publicMode && 'min-h-0 bg-transparent')}>
      {publicMode && (
        <header className="sticky top-0 z-30 h-[72px] bg-paper/92 backdrop-blur-md border-b border-line">
          <div className="mx-auto max-w-[1220px] px-5 h-full flex items-center justify-between gap-4">
            <button
              type="button"
              onClick={onHome}
              className="cursor-pointer flex items-center"
              aria-label="Back to CORTEXA Office home"
            >
              <BrandHorizontalAuto height={34} />
            </button>
            <div className="flex items-center gap-2">
              {onHome && <button type="button" className="btn-ghost btn-sm" onClick={onHome}>Home</button>}
              {onSignIn && <button type="button" className="btn-ghost btn-sm" onClick={onSignIn}>Sign in</button>}
              {onGetStarted && <button type="button" className="btn-primary btn-sm" onClick={onGetStarted}>Get started</button>}
            </div>
          </div>
        </header>
      )}

      <div className={cx('mx-auto max-w-[1160px]', publicMode ? 'px-5 py-10 sm:py-14' : 'py-1', 'space-y-8')}>
        {selectedPost ? (
          <article className="max-w-3xl mx-auto space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <button
                type="button"
                className="btn-ghost btn-sm"
                onClick={() => setSelectedSlug(null)}
              >
                <IcArrowLeft size={14} /> All feature guides
              </button>
              <div className="flex items-center gap-2">
                <button type="button" className="btn-ghost btn-sm" onClick={() => void copyPostLink(selectedPost)}>
                  <IcCopy size={13} /> Copy link
                </button>
                {canEdit && (
                  <button
                    type="button"
                    className="btn-ghost btn-sm"
                    onClick={() => {
                      if (publicMode && onHome) onHome();
                      nav({ name: 'ominet-admin' });
                    }}
                  >
                    <IcShield size={13} /> Manage in Owner Admin
                  </button>
                )}
              </div>
            </div>

            <header className="space-y-3 border-b border-line pb-6">
              <p className="font-mono text-[10.5px] uppercase tracking-[0.14em] text-ink-faint">
                {selectedPost.category} · {selectedPost.publishedAt} · {selectedPost.readMinutes} min read · {selectedPost.author}
              </p>
              <h1 className="font-editorial font-medium text-[clamp(30px,4vw,46px)] leading-[1.06] tracking-[-0.035em] text-ink text-balance">
                {selectedPost.title}
              </h1>
              <p className="text-[16px] leading-[1.68] text-ink-soft">
                {selectedPost.excerpt}
              </p>
            </header>

            {selectedPost.coverImage && (
              <div className="overflow-hidden rounded-[20px] border border-line bg-[#140e38]">
                <img
                  src={selectedPost.coverImage}
                  alt={selectedPost.title}
                  className="w-full aspect-[16/9] object-cover"
                />
              </div>
            )}

            <RichArticleBody body={selectedPost.body} />

            <div className="border-t border-line pt-6 grid sm:grid-cols-2 gap-3">
              {prevPost ? (
                <button
                  type="button"
                  onClick={() => openPost(prevPost)}
                  className="card p-4 text-left hover:border-pine-600/60 transition-colors cursor-pointer"
                >
                  <p className="font-mono text-[10px] uppercase tracking-[0.1em] text-ink-faint">← Previous guide</p>
                  <p className="font-display font-semibold text-[13.5px] text-ink mt-1 line-clamp-2">{prevPost.title}</p>
                </button>
              ) : <div />}
              {nextPost ? (
                <button
                  type="button"
                  onClick={() => openPost(nextPost)}
                  className="card p-4 text-left sm:text-right hover:border-pine-600/60 transition-colors cursor-pointer"
                >
                  <p className="font-mono text-[10px] uppercase tracking-[0.1em] text-ink-faint">Next guide →</p>
                  <p className="font-display font-semibold text-[13.5px] text-ink mt-1 line-clamp-2">{nextPost.title}</p>
                </button>
              ) : <div />}
            </div>
          </article>
        ) : (
          <>
            <header className="flex flex-wrap items-end justify-between gap-4 border-b border-line pb-6">
              <div className="max-w-2xl space-y-2">
                <p className="font-mono text-[10.5px] uppercase tracking-[0.15em] text-pine-600">
                  CORTEXA Office Blog · Complete Feature Guide
                </p>
                <h1 className="font-editorial font-medium text-[clamp(30px,4vw,48px)] leading-[1.05] tracking-[-0.04em] text-ink">
                  Every feature in CORTEXA Office, explained clearly.
                </h1>
                <p className="text-[14px] text-ink-soft leading-relaxed">
                  Explore detailed guides across documents, Issue Documents &amp; certificates, registry filing, executive desks, enterprise operations, cloud storage, offline vaults, and platform governance.
                </p>
              </div>
              {canEdit && (
                <button
                  type="button"
                  className="btn-ghost btn-sm"
                  onClick={() => {
                    if (publicMode && onHome) onHome();
                    nav({ name: 'ominet-admin' });
                  }}
                >
                  <IcShield size={13} /> Edit posts in Owner Admin
                </button>
              )}
            </header>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="Filter articles by category">
                {CATEGORIES.map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    role="tab"
                    aria-selected={category === cat}
                    onClick={() => setCategory(cat)}
                    className={cx(
                      'px-3 h-9 rounded-[10px] text-[12.5px] font-medium cursor-pointer transition-colors border',
                      category === cat
                        ? 'bg-ink text-paper border-ink'
                        : 'bg-card text-ink-soft border-line hover:text-ink',
                    )}
                  >
                    {cat}
                  </button>
                ))}
              </div>
              <div className="relative w-full sm:w-72">
                <IcSearch size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-faint pointer-events-none" />
                <input
                  className="input pl-9"
                  placeholder="Search features or guides…"
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                />
              </div>
            </div>

            {featured && (
              <button
                type="button"
                onClick={() => openPost(featured)}
                className="card w-full overflow-hidden grid lg:grid-cols-[1.1fr_0.9fr] text-left hover:border-pine-600/60 transition-colors cursor-pointer group"
              >
                {featured.coverImage && (
                  <div className="min-h-[260px] lg:min-h-[340px] bg-[#140e38] overflow-hidden">
                    <img
                      src={featured.coverImage}
                      alt={featured.title}
                      className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-500"
                    />
                  </div>
                )}
                <div className="p-6 sm:p-8 flex flex-col justify-between gap-5">
                  <div className="space-y-2.5">
                    <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-pine-600">
                      Featured · {featured.category} · {featured.readMinutes} min read
                    </p>
                    <h2 className="font-editorial font-medium text-[clamp(24px,2.8vw,34px)] leading-[1.1] tracking-[-0.03em] text-ink">
                      {featured.title}
                    </h2>
                    <p className="text-[13.5px] leading-[1.7] text-ink-soft">
                      {featured.excerpt}
                    </p>
                  </div>
                  <div className="flex items-center justify-between text-[12px] pt-3 border-t border-line-soft">
                    <span className="font-mono text-ink-faint">{featured.publishedAt}</span>
                    <span className="font-semibold text-pine-600">Read full guide →</span>
                  </div>
                </div>
              </button>
            )}

            {gridPosts.length === 0 ? (
              <div className="card p-10 text-center space-y-2">
                <p className="font-display font-bold text-[15px] text-ink">No matching articles</p>
                <p className="text-[13px] text-ink-faint">Try clearing your search or selecting another category.</p>
              </div>
            ) : (
              <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4 items-stretch">
                {gridPosts.map((post) => (
                  <button
                    key={post.id}
                    type="button"
                    onClick={() => openPost(post)}
                    className="card overflow-hidden flex flex-col text-left hover:border-pine-600/60 transition-colors cursor-pointer group"
                  >
                    {post.coverImage && (
                      <div className="h-44 bg-[#140e38] overflow-hidden shrink-0">
                        <img
                          src={post.coverImage}
                          alt={post.title}
                          className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-500"
                        />
                      </div>
                    )}
                    <div className="p-5 flex-1 flex flex-col justify-between gap-4">
                      <div className="space-y-1.5">
                        <p className="font-mono text-[9.5px] uppercase tracking-[0.12em] text-ink-faint">
                          {post.category} · {post.publishedAt} · {post.readMinutes} min
                        </p>
                        <h3 className="font-display font-bold text-[15.5px] text-ink leading-snug">{post.title}</h3>
                        <p className="text-[12.5px] leading-relaxed text-ink-soft line-clamp-3">{post.excerpt}</p>
                      </div>
                      <span className="text-[12px] font-semibold text-pine-600">Read guide →</span>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </>
        )}
      </div>

      {publicMode && (
        <footer className="border-t border-line bg-card mt-10">
          <div className="mx-auto max-w-[1220px] px-5 py-8 flex flex-wrap items-center justify-between gap-4">
            <BrandHorizontalAuto height={28} />
            <p className="text-[11px] text-ink-faint">© 2026 CORTEXA Office · Built by Ominet Digital.</p>
          </div>
        </footer>
      )}
    </div>
  );
}
