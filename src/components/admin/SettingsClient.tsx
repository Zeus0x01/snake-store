'use client';

import { useCallback, useEffect, useState } from 'react';
import { adminFetch, useAdminToast, Modal, fmtDateTime } from '@/components/admin/AdminUI';
import TelegramWebhookPanel from '@/components/admin/TelegramWebhookPanel';
import AdminImageField from '@/components/admin/AdminImageField';

type SettingsMap = Record<string, Record<string, unknown>>;
type AdminUser = { id: string; email: string; name: string; role: string; active: boolean; lastLoginAt: string | null; createdAt: string };
type GroupKey = 'general' | 'checkout' | 'orders' | 'website' | 'notifications';
type Tab = GroupKey | 'users';

type Field = { key: string; label: string; type?: 'text' | 'number' | 'textarea' | 'checkbox' | 'image'; help?: string; ltr?: boolean; folder?: string };

const GROUPS: { key: GroupKey; label: string; desc: string; fields: Field[] }[] = [
  {
    key: 'general',
    label: 'المتجر العام',
    desc: 'بيانات المتجر والتواصل والعملة والشحن الافتراضي.',
    fields: [
      { key: 'storeName', label: 'اسم المتجر', type: 'text' },
      { key: 'logo', label: 'شعار المتجر', type: 'image', folder: 'brand', help: 'ارفع صورة الشعار أو اترك الرابط الافتراضي.' },
      { key: 'contactPhone', label: 'هاتف التواصل', type: 'text', ltr: true },
      { key: 'supportEmail', label: 'بريد الدعم', type: 'text', ltr: true },
      { key: 'currency', label: 'العملة', type: 'text', ltr: true },
      { key: 'timeZone', label: 'المنطقة الزمنية', type: 'text', ltr: true },
      { key: 'defaultShippingCairo', label: 'شحن القاهرة (EGP)', type: 'number' },
      { key: 'defaultShippingOther', label: 'شحن المحافظات الأخرى (EGP)', type: 'number' },
      { key: 'freeShippingOver', label: 'شحن مجاني عند (EGP)', type: 'number' },
    ],
  },
  {
    key: 'checkout',
    label: 'الدفع والشيك أوت',
    desc: 'طرق الدفع المتاحة ونصوص صفحة إتمام الطلب.',
    fields: [
      { key: 'instapayEnabled', label: 'تفعيل الدفع عبر InstaPay', type: 'checkbox', help: 'الطريقة الأساسية والوحيدة النشطة افتراضيًا.' },
      { key: 'codEnabled', label: 'تفعيل الدفع عند الاستلام (COD)', type: 'checkbox', help: 'معطّل افتراضيًا. فعّله فقط إذا كنت جاهزًا لتحصيل نقدي عند التسليم.' },
      { key: 'shippingInfo', label: 'نص معلومات الشحن', type: 'textarea' },
      { key: 'checkoutNote', label: 'ملاحظة صفحة الدفع', type: 'textarea' },
    ],
  },
  {
    key: 'orders',
    label: 'الطلبات',
    desc: 'بادئة أرقام الطلبات وسلوك الإلغاء والمخزون.',
    fields: [
      { key: 'orderPrefix', label: 'بادئة رقم الطلب', type: 'text', ltr: true },
      { key: 'defaultStatus', label: 'الحالة الافتراضية للطلبات الجديدة', type: 'text', ltr: true },
      { key: 'restoreStockOnCancel', label: 'إرجاع المخزون تلقائيًا عند الإلغاء', type: 'checkbox' },
      { key: 'allowAdminCancel', label: 'السماح للإدارة بإلغاء الطلبات', type: 'checkbox' },
    ],
  },
  {
    key: 'website',
    label: 'الموقع والظهور',
    desc: 'شريط الإعلانات، وضع الصيانة، وبيانات SEO والتواصل الاجتماعي.',
    fields: [
      { key: 'announcementEnabled', label: 'إظهار الإعلان المنشور أعلى المتجر', type: 'checkbox', help: 'الإعلان هنا يُنشر مباشرة. لإدارة الإعلان كمسودة ومعاينة ثم نشر مؤكد استخدم صفحة «محتوى الموقع».' },
      { key: 'announcementText', label: 'نص الإعلان المنشور', type: 'text', help: 'يُفضّل إدارة الإعلان من صفحة المحتوى (مسودة + معاينة + تأكيد النشر).' },
      { key: 'maintenanceMode', label: 'وضع الصيانة (إغلاق المتجر مؤقتًا للزوار)', type: 'checkbox', help: 'لا يغلق لوحة التحكم.' },
      { key: 'seoTitle', label: 'عنوان SEO للرئيسية', type: 'text' },
      { key: 'seoDescription', label: 'وصف SEO للرئيسية', type: 'textarea' },
      { key: 'instagramUrl', label: 'رابط إنستجرام', type: 'text', ltr: true },
      { key: 'whatsappNumber', label: 'رقم واتساب', type: 'text', ltr: true },
    ],
  },
  {
    key: 'notifications',
    label: 'الإشعارات',
    desc: 'قنوات التنبيهات للإدارة. الإشعارات الداخلية و Web Push تعمل مباشرة؛ القنوات الأخرى تظهر كخيارات جاهزة.',
    fields: [
      { key: 'soundEnabled', label: 'تشغيل صوت التنبيه في اللوحة', type: 'checkbox' },
      { key: 'browserPushEnabled', label: 'إرسال إشعارات Web Push', type: 'checkbox' },
      { key: 'telegramEnabled', label: 'إشعارات تيليجرام (بوت SNAKE المخصص)', type: 'checkbox', help: 'إشعارات الأدمن عبر بوت SNAKE المخصص (@SNAKE0x01_BOT).' },
      { key: 'emailEnabled', label: 'إشعارات البريد الإلكتروني (تتطلب إعداد مزود)', type: 'checkbox' },
      { key: 'whatsappEnabled', label: 'إشعارات واتساب (تتطلب إعداد API)', type: 'checkbox' },
      { key: 'telegramChatId', label: 'معرّف محادثة تيليجرام', type: 'text', ltr: true, help: 'Chat ID المحادثة اللي هتستقبل إشعارات الأدمن.' },
      { key: 'notificationEmail', label: 'بريد استقبال الإشعارات', type: 'text', ltr: true },
    ],
  },
];

const ROLES = [
  { value: 'OWNER', label: 'المالك' },
  { value: 'MANAGER', label: 'مدير' },
  { value: 'CONTENT_EDITOR', label: 'محرر محتوى' },
  { value: 'ORDER_STAFF', label: 'موظف طلبات' },
];

type UserForm = { id?: string; name: string; email: string; role: string; active: boolean; password: string };

export default function SettingsClient({ isOwner, currentUserId }: { isOwner: boolean; currentUserId: string }) {
  const toast = useAdminToast();
  const [tab, setTab] = useState<Tab>('general');
  const [settings, setSettings] = useState<SettingsMap | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [users, setUsers] = useState<AdminUser[]>([]);
  const [usersLoading, setUsersLoading] = useState(false);
  const [userForm, setUserForm] = useState<UserForm | null>(null);
  const [userError, setUserError] = useState('');
  const [userBusy, setUserBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    const res = await adminFetch<{ settings?: SettingsMap }>('/api/admin/settings');
    if (res.ok && res.data.settings) setSettings(res.data.settings);
    else toast(res.data.error || 'تعذّر تحميل الإعدادات', true);
    setLoading(false);
  }, [toast]);

  const loadUsers = useCallback(async () => {
    setUsersLoading(true);
    const res = await adminFetch<{ users?: AdminUser[] }>('/api/admin/users');
    if (res.ok) setUsers(res.data.users || []);
    else toast(res.data.error || 'تعذّر تحميل المستخدمين', true);
    setUsersLoading(false);
  }, [toast]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => { if (tab === 'users') void loadUsers(); }, [tab, loadUsers]);

  function setValue(group: GroupKey, key: string, value: unknown) {
    setSettings((prev) => (prev ? { ...prev, [group]: { ...prev[group], [key]: value } } : prev));
  }

  async function saveGroup(group: GroupKey) {
    if (!settings) return;
    setSaving(true);
    const res = await adminFetch<{ settings?: Record<string, unknown> }>('/api/admin/settings', { method: 'PATCH', json: { group, patch: settings[group] } });
    setSaving(false);
    if (!res.ok) return toast(res.data.error || 'تعذّر حفظ الإعدادات', true);
    if (res.data.settings) setSettings((prev) => (prev ? { ...prev, [group]: res.data.settings as Record<string, unknown> } : prev));
    toast('تم حفظ الإعدادات بنجاح');
  }

  function openUser(u?: AdminUser) {
    setUserError('');
    setUserForm(u ? { id: u.id, name: u.name, email: u.email, role: u.role, active: u.active, password: '' } : { name: '', email: '', role: 'ORDER_STAFF', active: true, password: '' });
  }

  async function saveUser() {
    if (!userForm) return;
    setUserError('');
    if (userForm.name.trim().length < 2) return setUserError('الاسم قصير جدًا');
    if (!userForm.id && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(userForm.email.trim())) return setUserError('بريد إلكتروني غير صالح');
    if ((!userForm.id || userForm.password) && userForm.password.length < 8) return setUserError('كلمة السر يجب أن تكون 8 أحرف على الأقل');
    setUserBusy(true);
    const payload = userForm.id
      ? { id: userForm.id, name: userForm.name.trim(), role: userForm.role, active: userForm.active, ...(userForm.password ? { password: userForm.password } : {}) }
      : { name: userForm.name.trim(), email: userForm.email.trim(), role: userForm.role, password: userForm.password };
    const res = await adminFetch('/api/admin/users', { method: userForm.id ? 'PATCH' : 'POST', json: payload });
    setUserBusy(false);
    if (!res.ok) return setUserError(res.data.error || 'تعذّر حفظ المستخدم');
    toast(userForm.id ? 'تم تحديث المستخدم' : 'تمت إضافة المستخدم');
    setUserForm(null);
    void loadUsers();
  }

  async function deleteUser(u: AdminUser) {
    if (u.id === currentUserId) return;
    const ok = window.confirm(`حذف المستخدم «${u.name}» (${u.email}) نهائيًا؟\nستُلغى جلساته وصلاحياته فورًا. لا يمكن التراجع.`);
    if (!ok) return;
    setUserBusy(true);
    const res = await adminFetch<{ error?: string }>('/api/admin/users', { method: 'DELETE', json: { id: u.id } });
    setUserBusy(false);
    if (!res.ok) {
      toast(res.data.error || 'تعذّر حذف المستخدم', true);
      return;
    }
    toast('تم حذف المستخدم');
    void loadUsers();
  }

  const activeGroup = GROUPS.find((g) => g.key === tab);

  return (
    <div>
      <div className="ad-page-head">
        <div>
          <h1>الإعدادات</h1>
          <p>إعدادات المتجر والدفع والشحن والموقع والإشعارات، وإدارة مستخدمي لوحة التحكم والأدوار.</p>
        </div>
        {activeGroup && (
          <div className="ad-actions">
            <button type="button" className="ad-btn" onClick={() => void load()} disabled={loading}>⟳ إعادة التحميل</button>
            <button type="button" className="ad-btn ad-btn--dark" onClick={() => saveGroup(activeGroup.key)} disabled={saving || !settings}>
              {saving ? 'جاري الحفظ…' : 'حفظ التغييرات'}
            </button>
          </div>
        )}
      </div>

      <div className="ad-tabs">
        {GROUPS.map((g) => (
          <button key={g.key} type="button" className={`ad-tab${tab === g.key ? ' is-active' : ''}`} onClick={() => setTab(g.key)}>{g.label}</button>
        ))}
        {isOwner && <button type="button" className={`ad-tab${tab === 'users' ? ' is-active' : ''}`} onClick={() => setTab('users')}>المستخدمون والصلاحيات</button>}
      </div>

      {loading ? (
        <div className="ad-card"><div className="ad-empty">جاري تحميل الإعدادات…</div></div>
      ) : tab === 'users' ? (
        <div className="ad-card">
          <div className="ad-card-head">
            <div><h2>مستخدمو لوحة التحكم</h2><p>الأدوار تحدد الصلاحيات. تعطيل المستخدم يلغي جلساته فورًا مع الاحتفاظ بسجل نشاطه.</p></div>
            <button type="button" className="ad-btn ad-btn--dark ad-btn--sm" onClick={() => openUser()}>+ مستخدم جديد</button>
          </div>
          <div className="ad-card-body ad-card-body--flush">
            {usersLoading ? (
              <div className="ad-empty">جاري تحميل المستخدمين…</div>
            ) : (
              <div className="ad-table-wrap ad-table-wrap--cards">
                <table className="ad-table ad-table--cards">
                  <thead><tr><th>المستخدم</th><th>البريد</th><th>الدور</th><th>الحالة</th><th>آخر دخول</th><th></th></tr></thead>
                  <tbody>
                    {users.map((u) => (
                      <tr key={u.id}>
                        <td data-label="المستخدم"><span className="ad-strong">{u.name}</span>{u.id === currentUserId && <span className="ad-badge ad-badge--dark" style={{ marginRight: 6 }}>أنت</span>}</td>
                        <td data-label="البريد" className="ad-input-ltr">{u.email}</td>
                        <td data-label="الدور"><span className="ad-badge ad-badge--blue">{ROLES.find((r) => r.value === u.role)?.label || u.role}</span></td>
                        <td data-label="الحالة"><span className={`ad-badge ${u.active ? 'ad-badge--green' : 'ad-badge--red'}`}>{u.active ? 'نشط' : 'معطّل'}</span></td>
                        <td data-label="آخر دخول" className="ad-muted">{u.lastLoginAt ? fmtDateTime(u.lastLoginAt) : 'لم يدخل بعد'}</td>
                        <td data-label="">
                          <div className="ad-row" style={{ gap: 5, flexWrap: 'nowrap' }}>
                            <button type="button" className="ad-btn ad-btn--sm" onClick={() => openUser(u)}>تعديل</button>
                            {u.id !== currentUserId && (
                              <button type="button" className="ad-btn ad-btn--red ad-btn--sm" disabled={userBusy} onClick={() => void deleteUser(u)}>حذف</button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <div className="ad-card-body">
              <div className="ad-alert ad-alert--info">
                <b>مصفوفة الأدوار:</b> المالك (كل الصلاحيات بما فيها الإعدادات والمستخدمون) · المدير (الطلبات، المنتجات، المخزون، العملاء، الكوبونات، المحتوى، التحليلات) · محرر المحتوى (المحتوى، المجموعات، الدروب، اللوك بوك، الصور) · موظف الطلبات (عرض الطلبات والعملاء والمنتجات والمخزون وإدارة الطلبات).
              </div>
            </div>
          </div>
        </div>
      ) : activeGroup && settings ? (
        <div className="ad-card">
          <div className="ad-card-head"><div><h2>{activeGroup.label}</h2><p>{activeGroup.desc}</p></div></div>
          <div className="ad-card-body ad-stack">
            <div className="ad-form-grid">
              {activeGroup.fields.map((f) => {
                const value = settings[activeGroup.key]?.[f.key];
                if (f.type === 'checkbox') {
                  return (
                    <div className="ad-field" key={f.key}>
                      <span>{f.label}</span>
                      <label className="ad-check" style={{ minHeight: 36 }}>
                        <input type="checkbox" checked={Boolean(value)} onChange={(e) => setValue(activeGroup.key, f.key, e.target.checked)} />
                        {f.help || 'مفعّل'}
                      </label>
                    </div>
                  );
                }
                if (f.type === 'image') {
                  return (
                    <AdminImageField
                      key={f.key}
                      label={f.label}
                      value={String(value ?? '')}
                      onChange={(v) => setValue(activeGroup.key, f.key, v)}
                      folder={f.folder || 'uploads'}
                      hint={f.help}
                      className="ad-span-2"
                    />
                  );
                }
                if (f.type === 'textarea') {
                  return (
                    <label className="ad-field ad-span-2" key={f.key}>
                      <span>{f.label}</span>
                      <textarea className="ad-textarea" style={{ minHeight: 75 }} value={String(value ?? '')} onChange={(e) => setValue(activeGroup.key, f.key, e.target.value)} />
                      {f.help && <small>{f.help}</small>}
                    </label>
                  );
                }
                return (
                  <label className="ad-field" key={f.key}>
                    <span>{f.label}</span>
                    <input
                      className={`ad-input${f.ltr ? ' ad-input-ltr' : ''}`}
                      type={f.type === 'number' ? 'number' : 'text'}
                      value={value === null || value === undefined ? '' : String(value)}
                      onChange={(e) => setValue(activeGroup.key, f.key, f.type === 'number' ? (e.target.value === '' ? 0 : Number(e.target.value)) : e.target.value)}
                    />
                    {f.help && <small>{f.help}</small>}
                  </label>
                );
              })}
            </div>
            {activeGroup.key === 'notifications' && <TelegramWebhookPanel />}
            {activeGroup.key === 'checkout' && (
              <div className="ad-alert ad-alert--warn">
                ملاحظة: InstaPay هي طريقة الدفع النشطة. لا تفعّل «الدفع عند الاستلام» إلا بعد التأكد من جاهزية التحصيل النقدي. تغيير إعدادات الشحن هنا يؤثر على الطلبات الجديدة فقط ولا يعدّل طلبات سابقة.
              </div>
            )}
            {activeGroup.key === 'notifications' && (
              <div className="ad-alert ad-alert--info">
                قنوات تيليجرام والبريد وواتساب تحتاج بيانات اتصال ومفاتيح خاصة لا تُحفظ من هذه الشاشة لأسباب أمنية. Web Push والإشعارات الداخلية جاهزان للعمل فورًا — فعّل الاشتراك من صفحة «الإشعارات».
              </div>
            )}
            <div className="ad-row">
              <button type="button" className="ad-btn ad-btn--dark" onClick={() => saveGroup(activeGroup.key)} disabled={saving}>{saving ? 'جاري الحفظ…' : 'حفظ التغييرات'}</button>
              <span className="ad-small ad-muted">تُسجَّل كل عملية حفظ في سجل النشاط باسمك.</span>
            </div>
          </div>
        </div>
      ) : null}

      {userForm && (
        <Modal
          title={userForm.id ? `تعديل مستخدم — ${userForm.email}` : 'إضافة مستخدم إداري'}
          size="ad-modal--sm"
          onClose={() => { if (!userBusy) setUserForm(null); }}
          footer={<><button type="button" className="ad-btn" onClick={() => setUserForm(null)} disabled={userBusy}>إلغاء</button><button type="button" className="ad-btn ad-btn--dark" onClick={saveUser} disabled={userBusy}>{userBusy ? 'جاري الحفظ…' : 'حفظ'}</button></>}
        >
          {userError && <div className="ad-alert ad-alert--err" style={{ marginBottom: 12 }}>{userError}</div>}
          <div className="ad-stack">
            <label className="ad-field"><span>الاسم *</span><input className="ad-input" value={userForm.name} onChange={(e) => setUserForm({ ...userForm, name: e.target.value })} /></label>
            <label className="ad-field"><span>البريد الإلكتروني *</span><input className="ad-input ad-input-ltr" type="email" value={userForm.email} onChange={(e) => setUserForm({ ...userForm, email: e.target.value })} disabled={Boolean(userForm.id)} /></label>
            <label className="ad-field">
              <span>الدور *</span>
              <select className="ad-select" value={userForm.role} onChange={(e) => setUserForm({ ...userForm, role: e.target.value })} disabled={userForm.id === currentUserId}>
                {ROLES.map((r) => (<option key={r.value} value={r.value}>{r.label}</option>))}
              </select>
            </label>
            {userForm.id && (
              <div className="ad-field">
                <span>الحالة</span>
                <label className="ad-check"><input type="checkbox" checked={userForm.active} disabled={userForm.id === currentUserId} onChange={(e) => setUserForm({ ...userForm, active: e.target.checked })} /> الحساب نشط</label>
              </div>
            )}
            <label className="ad-field">
              <span>{userForm.id ? 'كلمة سر جديدة (اتركها فارغة لعدم التغيير)' : 'كلمة السر *'}</span>
              <input className="ad-input ad-input-ltr" type="password" autoComplete="new-password" value={userForm.password} onChange={(e) => setUserForm({ ...userForm, password: e.target.value })} placeholder="8 أحرف على الأقل" />
              {userForm.id && <small>تغيير كلمة السر أو تعطيل الحساب يلغي جميع جلسات هذا المستخدم فورًا.</small>}
            </label>
          </div>
        </Modal>
      )}
    </div>
  );
}
