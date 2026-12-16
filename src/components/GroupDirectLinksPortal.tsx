import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  buildDirectLoginUrl,
  DirectLinkGroupItem,
  DirectLinkGroupRecord,
  fetchDirectLinkGroup,
} from '../services/platformService';
import { BrandLogo, LivingBackground } from './BrandLogo';
import { SectionSkeleton } from './LoadingViews';

interface GroupDirectLinksPortalProps {
  groupId: string;
  onOpenAccount: (item: DirectLinkGroupItem) => Promise<string | null>;
  onExitToLogin: () => void;
}

export const GroupDirectLinksPortal: React.FC<GroupDirectLinksPortalProps> = ({
  groupId,
  onOpenAccount,
  onExitToLogin,
}) => {
  const prefersReducedMotion = useReducedMotion();
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [group, setGroup] = useState<DirectLinkGroupRecord | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [openingUserId, setOpeningUserId] = useState<string | null>(null);
  const [copiedUserId, setCopiedUserId] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const loadGroup = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    const res = await fetchDirectLinkGroup(groupId);
    setLoading(false);
    if (res.error || !res.data) {
      setErrorMsg(res.error || 'تعذر فتح رابط المجموعة المحددة.');
      setGroup(null);
      return;
    }
    setGroup(res.data);
  }, [groupId]);

  useEffect(() => {
    void loadGroup();
  }, [loadGroup]);

  const filteredItems = useMemo(() => {
    if (!group) return [];
    const q = searchQuery.trim();
    if (!q) return group.items;
    return group.items.filter(
      (item) =>
        item.name.includes(q) ||
        item.roleTitle.includes(q) ||
        item.scopeLabel.includes(q)
    );
  }, [group, searchQuery]);

  const handleOpenAccount = async (item: DirectLinkGroupItem) => {
    if (openingUserId) return;
    setActionNotice(null);
    setOpeningUserId(item.userId);
    try {
      const err = await onOpenAccount(item);
      if (err) {
        setActionNotice({ type: 'error', text: err });
      }
    } finally {
      setOpeningUserId(null);
    }
  };

  const handleCopyItemLink = async (item: DirectLinkGroupItem) => {
    const url = buildDirectLoginUrl(item.nationalId, item.token);
    try {
      await navigator.clipboard?.writeText(url);
      setCopiedUserId(item.userId);
      setActionNotice({
        type: 'success',
        text: `تم نسخ رابط «${item.name}» بنجاح.`,
      });
      window.setTimeout(() => {
        setCopiedUserId((prev) => (prev === item.userId ? null : prev));
      }, 2200);
    } catch {
      setActionNotice({
        type: 'error',
        text: 'تعذر نسخ الرابط تلقائيًا. يرجى المحاولة مرة أخرى.',
      });
    }
  };

  const formatCreatedDate = (iso: string): string => {
    try {
      return new Intl.DateTimeFormat('ar-SA', {
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      }).format(new Date(iso));
    } catch {
      return '';
    }
  };

  return (
    <div
      dir="rtl"
      className="min-h-screen bg-light-surface text-light-on-surface relative overflow-x-hidden"
    >
      <LivingBackground variant="platform" />

      <main className="relative z-10 max-w-3xl mx-auto px-4 sm:px-6 py-8 sm:py-12 flex flex-col gap-6">
        {/* Top Header */}
        <motion.header
          initial={prefersReducedMotion ? false : { opacity: 0, y: -10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
          className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-xl px-5 py-4 sm:px-6 sm:py-5 shadow-sm flex flex-wrap items-center justify-between gap-4"
        >
          <div className="flex items-center gap-3.5 min-w-0">
            <BrandLogo size={38} />
            <div className="min-w-0">
              <h1 className="font-headline text-lg sm:text-xl font-bold text-light-on-surface leading-relaxed py-0.5">
                {group?.label || 'بوابة الدخول المباشر للمجموعة'}
              </h1>
              {group && (
                <p className="text-xs sm:text-sm text-light-on-surface-variant tabular-nums">
                  {group.items.length} {group.items.length === 1 ? 'حساب' : 'حسابات'}
                  {group.createdAt ? ` · ${formatCreatedDate(group.createdAt)}` : ''}
                </p>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={onExitToLogin}
            className="min-h-[40px] px-3.5 py-2 rounded-lg border border-light-outline-variant bg-light-surface-container-lowest hover:bg-light-surface-container-low text-light-on-surface font-label text-sm font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
          >
            <span className="material-symbols-outlined text-[18px]">arrow_forward</span>
            <span>صفحة تسجيل الدخول</span>
          </button>
        </motion.header>

        {/* Action feedback banner */}
        <AnimatePresence>
          {actionNotice && (
            <motion.div
              key="group-portal-notice"
              initial={prefersReducedMotion ? false : { opacity: 0, y: -6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.2 }}
              className={`rounded-lg px-4 py-3 text-sm font-medium flex items-center justify-between gap-3 border ${
                actionNotice.type === 'success'
                  ? 'bg-emerald-50/90 border-emerald-200 text-emerald-900'
                  : 'bg-rose-50/90 border-rose-200 text-rose-900'
              }`}
            >
              <div className="flex items-center gap-2 min-w-0">
                <span className="material-symbols-outlined text-[19px] shrink-0">
                  {actionNotice.type === 'success' ? 'check_circle' : 'error'}
                </span>
                <span className="leading-relaxed">{actionNotice.text}</span>
              </div>
              <button
                type="button"
                onClick={() => setActionNotice(null)}
                className="p-1 rounded hover:bg-black/5 shrink-0"
                aria-label="إغلاق التنبيه"
              >
                <span className="material-symbols-outlined text-[18px]">close</span>
              </button>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Main Content */}
        {loading ? (
          <SectionSkeleton cardsCount={0} rowsCount={4} compact />
        ) : errorMsg ? (
          <motion.section
            initial={prefersReducedMotion ? false : { opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.3 }}
            className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-xl p-8 text-center shadow-sm flex flex-col items-center gap-3"
          >
            <div className="w-12 h-12 rounded-full bg-rose-50 text-rose-700 flex items-center justify-center">
              <span className="material-symbols-outlined text-[26px]">link_off</span>
            </div>
            <h2 className="font-headline text-lg font-bold text-light-on-surface leading-relaxed">
              تعذر فتح قائمة الروابط
            </h2>
            <p className="text-sm text-light-on-surface-variant max-w-md leading-relaxed">
              {errorMsg}
            </p>
            <div className="pt-2 flex flex-wrap items-center justify-center gap-2.5">
              <button
                type="button"
                onClick={loadGroup}
                className="min-h-[40px] px-4 py-2 rounded-lg border border-light-outline-variant hover:bg-light-surface-container-low font-label text-sm font-medium inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <span className="material-symbols-outlined text-[18px]">refresh</span>
                <span>إعادة المحاولة</span>
              </button>
              <button
                type="button"
                onClick={onExitToLogin}
                className="min-h-[40px] px-4 py-2 rounded-lg bg-light-primary text-light-on-primary hover:bg-light-primary-container font-label text-sm font-medium inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <span>الذهاب لتسجيل الدخول</span>
              </button>
            </div>
          </motion.section>
        ) : group && group.items.length === 0 ? (
          <motion.section
            initial={prefersReducedMotion ? false : { opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-xl p-8 text-center shadow-sm flex flex-col items-center gap-3"
          >
            <span className="material-symbols-outlined text-[36px] text-light-on-surface-variant">
              group_off
            </span>
            <p className="text-base font-medium text-light-on-surface">
              لا توجد حسابات مفعلة داخل هذا الرابط حاليًا.
            </p>
          </motion.section>
        ) : (
          <motion.section
            initial={prefersReducedMotion ? false : { opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
            className="flex flex-col gap-3.5"
          >
            {/* Optional search box when group has more than 5 people */}
            {group && group.items.length > 5 && (
              <div className="relative">
                <span className="material-symbols-outlined text-[19px] text-light-on-surface-variant absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none">
                  search
                </span>
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="ابحث بالاسم للوصول السريع..."
                  className="w-full min-h-[44px] rounded-xl border border-light-outline-variant bg-light-surface-container-lowest/95 pr-10 pl-4 py-2 text-sm text-light-on-surface placeholder:text-light-on-surface-variant/70 focus:outline-none focus:border-light-primary transition-colors shadow-sm"
                />
              </div>
            )}

            {/* Calm Account List */}
            <div className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-xl shadow-sm divide-y divide-light-outline-variant/60 overflow-hidden">
              {filteredItems.length === 0 ? (
                <div className="p-8 text-center text-sm text-light-on-surface-variant">
                  لا توجد نتائج مطابقة لـ «{searchQuery.trim()}»
                </div>
              ) : (
                filteredItems.map((item, idx) => {
                  const isOpening = openingUserId === item.userId;
                  const isCopied = copiedUserId === item.userId;

                  return (
                    <motion.div
                      key={item.userId}
                      initial={prefersReducedMotion ? false : { opacity: 0, y: 10 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{
                        duration: 0.28,
                        delay: prefersReducedMotion ? 0 : Math.min(idx * 0.04, 0.28),
                        ease: [0.22, 1, 0.36, 1],
                      }}
                      className="px-4 py-4 sm:px-6 sm:py-4.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3.5 hover:bg-light-surface-container-low/50 transition-colors"
                    >
                      {/* Person Name & Quiet Metadata */}
                      <div className="flex items-center gap-3.5 min-w-0">
                        <div
                          aria-hidden="true"
                          className="w-10 h-10 rounded-full bg-light-primary/10 text-light-primary flex items-center justify-center font-headline font-bold text-base shrink-0"
                        >
                          {item.name.trim().charAt(0) || '؟'}
                        </div>
                        <div className="min-w-0">
                          <h2 className="font-headline text-base sm:text-[17px] font-bold text-light-on-surface leading-relaxed py-0.5 truncate">
                            {item.name}
                          </h2>
                          <p className="text-xs sm:text-sm text-light-on-surface-variant truncate leading-relaxed">
                            {item.roleTitle}
                            {item.scopeLabel ? ` · ${item.scopeLabel}` : ''}
                          </p>
                        </div>
                      </div>

                      {/* Actions: Open Account + Copy Link */}
                      <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
                        <motion.button
                          type="button"
                          whileTap={prefersReducedMotion ? undefined : { scale: 0.97 }}
                          onClick={() => void handleOpenAccount(item)}
                          disabled={Boolean(openingUserId)}
                          className="min-h-[42px] px-4 py-2 rounded-lg bg-light-primary text-light-on-primary hover:bg-light-primary-container disabled:opacity-60 font-label text-sm font-medium inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 transition-colors shadow-xs"
                        >
                          {isOpening ? (
                            <>
                              <span className="w-4 h-4 border-2 border-light-on-primary/35 border-t-light-on-primary rounded-full animate-spin" />
                              <span>جاري الفتح...</span>
                            </>
                          ) : (
                            <>
                              <span className="material-symbols-outlined text-[18px]">login</span>
                              <span>فتح حساب</span>
                            </>
                          )}
                        </motion.button>

                        <motion.button
                          type="button"
                          whileTap={prefersReducedMotion ? undefined : { scale: 0.97 }}
                          onClick={() => void handleCopyItemLink(item)}
                          className={`min-h-[42px] px-3.5 py-2 rounded-lg border font-label text-sm font-medium inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 transition-colors ${
                            isCopied
                              ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
                              : 'border-light-outline-variant bg-light-surface-container-lowest hover:bg-light-surface-container-low text-light-on-surface'
                          }`}
                        >
                          <span className="material-symbols-outlined text-[18px]">
                            {isCopied ? 'check' : 'content_copy'}
                          </span>
                          <span>{isCopied ? 'تم النسخ' : 'نسخ الرابط'}</span>
                        </motion.button>
                      </div>
                    </motion.div>
                  );
                })
              )}
            </div>
          </motion.section>
        )}
      </main>
    </div>
  );
};
