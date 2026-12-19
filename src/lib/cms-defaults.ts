export type HeroContent = {
  kickerLeft: string;
  kickerRight: string;
  titleLines: string[];
  description: string;
  ctaLabel: string;
  ctaHref: string;
  heroImage: string;
  mobileHeroImage: string;
  heroProductId: string;
  showCount: boolean;
  footerText: string;
};

export type DropSectionContent = {
  label: string;
  heading: string;
  badgeFallback: string;
  productIds: string[];
  showColorHint: boolean;
};

export type StatementContent = {
  label: string;
  titleLines: string[];
  body: string;
  specs: { value: string; label: string }[];
};

export type FinalCtaContent = {
  label: string;
  titleLines: string[];
  body: string;
  ctaLabel: string;
  ctaHref: string;
  image: string;
  featuredProductId: string;
};

export type HomeSectionDefault = {
  key: string;
  type: string;
  name: string;
  position: number;
  content: Record<string, unknown>;
};

export const HOME_SECTION_DEFAULTS: HomeSectionDefault[] = [
  {
    key: 'hero',
    type: 'hero',
    name: 'الهيرو الرئيسي',
    position: 0,
    content: {
      kickerLeft: 'DROP 01 — CAIRO',
      kickerRight: 'EST. 2026',
      titleLines: ['SNAKE', 'FORM AND', 'FUNCTION.'],
      description: '',
      ctaLabel: 'VIEW COLLECTION',
      ctaHref: '/shop',
      heroImage: '',
      mobileHeroImage: '',
      heroProductId: '',
      showCount: true,
      footerText: 'SCROLL TO EXPLORE',
    } satisfies HeroContent,
  },
  {
    key: 'drop',
    type: 'products',
    name: 'قسم المنتجات',
    position: 1,
    content: {
      label: '01 — COLLECTION',
      heading: 'PIECES / CAIRO',
      badgeFallback: 'DROP 01',
      productIds: [],
      showColorHint: true,
    } satisfies DropSectionContent,
  },
  {
    key: 'statement',
    type: 'statement',
    name: 'رسالة العلامة',
    position: 2,
    content: {
      label: '02 — SNAKE',
      titleLines: ['LESS NOISE.', 'MORE FORM.'],
      body:
        'قطع مصممة للاستخدام اليومي: قصّات مدروسة، تفاصيل عملية، وإصدار محدود بكميات صغيرة. تركيزنا على المنتج نفسه وجودة التفاصيل.',
      specs: [
        { value: 'PIECES', label: 'DROP 01' },
        { value: 'INSTAPAY', label: 'PAYMENT' },
        { value: '24—48H', label: 'CAIRO DELIVERY' },
      ],
    } satisfies StatementContent,
  },
  {
    key: 'final',
    type: 'cta',
    name: 'بانر الخاتمة',
    position: 3,
    content: {
      label: '03 — AVAILABLE NOW',
      titleLines: ['THE DROP', 'IS LIVE.'],
      body:
        'المجموعة متاحة الآن. الدفع عبر InstaPay، والتوصيل خلال 24–48 ساعة، والاستبدال خلال 14 يومًا وفق السياسة.',
      ctaLabel: 'VIEW COLLECTION',
      ctaHref: '/shop',
      image: '',
      featuredProductId: '',
    } satisfies FinalCtaContent,
  },
];

export const PAGE_DEFAULTS = [
  {
    slug: 'about',
    title: 'ABOUT SNAKE',
    seoTitle: 'عن SNAKE — قصتنا',
    seoDescription: 'SNAKE علامة ملابس مصرية مستقلة تقدم قطعًا محدودة بتصميم يجمع الشكل والوظيفة.',
    body:
      'SNAKE علامة ملابس مستقلة من القاهرة.\n\nنصمم قطعًا محدودة بكميات صغيرة، تجمع بين الشكل والوظيفة: قصّات مدروسة، خامات مريحة، وتفاصيل عملية للاستخدام اليومي.\n\nكل إصدار يُنتج مرة واحدة ولا يُعاد بنفس التفاصيل. شكرًا لأنك جزء من الحكاية.',
  },
  {
    slug: 'policies',
    title: 'POLICIES',
    seoTitle: 'السياسات — SNAKE',
    seoDescription: 'سياسات الشحن والاستبدال والخصوصية لمتجر SNAKE.',
    body:
      'الشحن:\nنشحن لجميع محافظات مصر خلال 24–48 ساعة من تأكيد الطلب. رسوم الشحن تُحسب عند الطلب حسب المحافظة.\n\nالدفع:\nالدفع متاح عبر InstaPay فقط حاليًا. يتم تأكيد الطلب بعد مراجعة تحويل الدفع.\n\nالاستبدال:\nيمكنك طلب الاستبدال خلال 14 يومًا من الاستلام بشرط أن تكون القطعة بحالتها الأصلية وبكامل ملصقاتها.\n\nالخصوصية:\nنستخدم بياناتك (الاسم، الهاتف، العنوان) فقط لتنفيذ الطلب والتواصل معك بشأنه، ولا نشاركها مع أي طرف آخر.',
  },
];

export const NAV_DEFAULTS = [
  { location: 'header', label: 'SHOP', labelAr: 'المجموعة', href: '/shop', position: 0 },
  { location: 'header', label: 'ABOUT', labelAr: 'العلامة', href: '/about', position: 1 },
  { location: 'header', label: 'CART', labelAr: 'السلة', href: '/cart', position: 2 },
  { location: 'footer', label: 'SHOP', labelAr: 'المجموعة', href: '/shop', position: 0 },
  { location: 'footer', label: 'ABOUT', labelAr: 'العلامة', href: '/about', position: 1 },
  { location: 'footer', label: 'POLICIES', labelAr: 'السياسات', href: '/policies', position: 2 },
  { location: 'footer', label: 'TRACK ORDER', labelAr: 'تتبع الطلب', href: '/track-order', position: 3 },
];

export const TEMPLATE_DEFAULTS = [
  {
    key: 'order_created',
    name: 'تأكيد استلام الطلب',
    subject: 'تم استلام طلبك من SNAKE',
    body: 'مرحبًا {{customerName}}، استلمنا طلبك رقم {{orderNumber}} بقيمة {{total}} EGP. سنراجعه ونتواصل معك قريبًا.',
  },
  {
    key: 'payment_submitted',
    name: 'إرسال بيانات الدفع',
    subject: 'بانتظار مراجعة الدفع — {{orderNumber}}',
    body: 'شكرًا لك، تم استلام بيانات الدفع لطلبك {{orderNumber}}. سيتم مراجعة التحويل وتأكيد الطلب خلال وقت قصير.',
  },
  {
    key: 'payment_verified',
    name: 'تأكيد الدفع',
    subject: 'تم تأكيد دفع طلب {{orderNumber}}',
    body: 'تم توثيق دفع طلبك {{orderNumber}} بنجاح. الطلب الآن قيد التجهيز.',
  },
  {
    key: 'payment_rejected',
    name: 'رفض إثبات الدفع',
    subject: 'مشكلة في إثبات الدفع — {{orderNumber}}',
    body: 'لم نتمكن من توثيق التحويل الخاص بالطلب {{orderNumber}}. تواصل معنا عبر واتساب لمراجعة البيانات.',
  },
  {
    key: 'order_shipped',
    name: 'شحن الطلب',
    subject: 'طلبك {{orderNumber}} في الطريق',
    body: 'تم تسليم طلبك {{orderNumber}} لشركة الشحن. رقم التتبع: {{trackingNumber}}.',
  },
  {
    key: 'order_delivered',
    name: 'تسليم الطلب',
    subject: 'تم تسليم طلبك {{orderNumber}}',
    body: 'نتمنى أن تعجبك القطع! تم تسليم الطلب {{orderNumber}}. يسعدنا استقبال رأيك.',
  },
  {
    key: 'order_cancelled',
    name: 'إلغاء الطلب',
    subject: 'تم إلغاء طلبك {{orderNumber}}',
    body: 'تم إلغاء الطلب {{orderNumber}}. لو لديك أي استفسار تواصل معنا.',
  },
];
