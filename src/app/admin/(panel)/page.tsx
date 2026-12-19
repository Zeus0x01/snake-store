import Link from 'next/link';
import { requireAdminPage } from '@/lib/auth';
import { hasPermission } from '@/lib/permissions';
import { getOverviewData } from '@/server/analytics';
import { ORDER_STATUS_LABELS, PAYMENT_STATUS_LABELS, egp, fmtDateTime, statusBadgeClass, paymentBadgeClass } from '@/lib/admin-format';

export const dynamic = 'force-dynamic';

export default async function AdminDashboardPage() {
  const auth = await requireAdminPage('overview.view');
  if (!auth.authenticated || !auth.admin) return null;
  if (!auth.allowed) {
    return (
      <div className="ad-card">
        <div className="ad-empty">
          <b>غير مصرح</b>
          دورك الحالي لا يملك صلاحية عرض لوحة التحكم.
        </div>
      </div>
    );
  }

  const data = await getOverviewData();
  const canOrders = hasPermission(auth.admin.role, 'orders.view');
  const canProducts = hasPermission(auth.admin.role, 'products.view');

  return (
    <div>
      <div className="ad-page-head">
        <div>
          <h1>أهلًا، {auth.admin.name.split(' ')[0]} 👋</h1>
          <p>ملخص مباشر لمتجر SNAKE — الإيرادات المحصلة لا تشمل أي طلبات غير مدفوعة.</p>
        </div>
        <div className="ad-actions">
          {canOrders && (
            <Link href="/admin/orders" className="ad-btn ad-btn--dark">
              إدارة الطلبات
            </Link>
          )}
          {canProducts && (
            <Link href="/admin/products" className="ad-btn">
              المنتجات
            </Link>
          )}
        </div>
      </div>

      <div className="ad-grid ad-grid--stats">
        <div className="ad-stat ad-stat--green">
          <div className="ad-row ad-row--between">
            <span className="ad-stat-label">الإيرادات المحصلة</span>
            <span className="ad-stat-ico">✓</span>
          </div>
          <span className="ad-stat-value">{egp(data.collectedRevenue)}</span>
          <span className="ad-stat-sub">{data.paidOrders} طلب مدفوع ومؤكد الدفع فقط</span>
        </div>
        <div className="ad-stat ad-stat--amber">
          <div className="ad-row ad-row--between">
            <span className="ad-stat-label">مبالغ بانتظار الدفع / المراجعة</span>
            <span className="ad-stat-ico">◷</span>
          </div>
          <span className="ad-stat-value">{egp(data.pendingRevenue)}</span>
          <span className="ad-stat-sub">{data.pendingPayments} طلب غير محصل بعد</span>
        </div>
        <div className="ad-stat">
          <div className="ad-row ad-row--between">
            <span className="ad-stat-label">إجمالي الطلبات</span>
            <span className="ad-stat-ico">▤</span>
          </div>
          <span className="ad-stat-value">{data.totalOrders}</span>
          <span className="ad-stat-sub">{data.activeOrders} طلب نشط (بدون الملغي)</span>
        </div>
        <div className="ad-stat">
          <div className="ad-row ad-row--between">
            <span className="ad-stat-label">متوسط قيمة الطلب</span>
            <span className="ad-stat-ico">◫</span>
          </div>
          <span className="ad-stat-value">{egp(data.aov)}</span>
          <span className="ad-stat-sub">إجمالي الطلبات النشطة ÷ عددها</span>
        </div>
      </div>

      {(data.attention.verificationOrders.length > 0 ||
        data.attention.delayedOrders.length > 0 ||
        data.attention.failedDeliveries > 0 ||
        data.attention.outOfStockCount > 0) && (
        <div className="ad-card" style={{ marginBottom: 14 }}>
          <div className="ad-card-head">
            <h2>يحتاج انتباهك الآن</h2>
            <span className="ad-badge ad-badge--amber">مهام معلّقة</span>
          </div>
          <div className="ad-card-body ad-grid ad-grid--2">
            {data.attention.verificationOrders.length > 0 && (
              <div className="ad-alert ad-alert--warn">
                <b>دفعات بانتظار المراجعة ({data.attention.verificationOrders.length})</b>
                <div style={{ marginTop: 8, display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {data.attention.verificationOrders.map((o) => (
                    <Link key={o.id} href={`/admin/orders/${o.id}`} className="ad-row ad-row--between" style={{ fontSize: 12.5 }}>
                      <span>{o.number} — {o.customerName}</span>
                      <b>{egp(o.total)}</b>
                    </Link>
                  ))}
                </div>
              </div>
            )}
            {data.attention.delayedOrders.length > 0 && (
              <div className="ad-alert ad-alert--info">
                <b>طلبات مفتوحة أكثر من 24 ساعة ({data.attention.delayedOrders.length})</b>
                <div style={{ marginTop: 8, display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {data.attention.delayedOrders.slice(0, 5).map((o) => (
                    <Link key={o.id} href={`/admin/orders/${o.id}`} className="ad-row ad-row--between" style={{ fontSize: 12.5 }}>
                      <span>{o.number} — {o.customerName}</span>
                      <span className="ad-badge">{ORDER_STATUS_LABELS[o.status] || o.status}</span>
                    </Link>
                  ))}
                </div>
              </div>
            )}
            <div className="ad-alert ad-alert--info">
              <b>المخزون</b>
              <p style={{ margin: '6px 0 0' }}>
                {data.attention.outOfStockCount > 0
                  ? `يوجد ${data.attention.outOfStockCount} مقاس نفد مخزونه.`
                  : 'لا توجد مقاسات نفد مخزونها حاليًا.'}{' '}
                {data.lowStock.length > 0 ? `و${data.lowStock.length} مقاس مخزونه منخفض.` : ''}
              </p>
              {hasPermission(auth.admin.role, 'inventory.view') && (
                <Link href="/admin/inventory" className="ad-btn ad-btn--sm" style={{ marginTop: 8 }}>
                  فتح المخزون
                </Link>
              )}
            </div>
            {data.attention.failedDeliveries > 0 && (
              <div className="ad-alert ad-alert--err">
                <b>فشل تسليم {data.attention.failedDeliveries} إشعار</b>
                <p style={{ margin: '6px 0 0' }}>راجع إعدادات الإشعارات والمتصفحات المشتركة.</p>
                <Link href="/admin/notifications" className="ad-btn ad-btn--sm" style={{ marginTop: 8 }}>
                  مراجعة الإشعارات
                </Link>
              </div>
            )}
          </div>
        </div>
      )}

      <div className="ad-split">
        <div className="ad-stack">
          <div className="ad-card">
            <div className="ad-card-head">
              <div>
                <h2>أحدث الطلبات</h2>
                <p>آخر 8 طلبات واردة إلى المتجر</p>
              </div>
              {canOrders && <Link href="/admin/orders" className="ad-btn ad-btn--sm">كل الطلبات ↗</Link>}
            </div>
            <div className="ad-card-body ad-card-body--flush">
              {data.recentOrders.length === 0 ? (
                <div className="ad-empty">لا توجد طلبات بعد. أول طلب جديد سيظهر هنا فورًا مع إشعار.</div>
              ) : (
                <div className="ad-table-wrap">
                  <table className="ad-table">
                    <thead>
                      <tr>
                        <th>الطلب</th>
                        <th>العميل</th>
                        <th>الإجمالي</th>
                        <th>حالة الطلب</th>
                        <th>حالة الدفع</th>
                        <th>التاريخ</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.recentOrders.map((o) => (
                        <tr key={o.id}>
                          <td>
                            {canOrders ? (
                              <Link href={`/admin/orders/${o.id}`} className="ad-code">{o.number}</Link>
                            ) : (
                              <span className="ad-code">{o.number}</span>
                            )}
                          </td>
                          <td>
                            <span className="ad-strong">{o.customerName}</span>
                            <div className="ad-muted">{o.city}</div>
                          </td>
                          <td className="ad-num ad-strong">{egp(o.total)}</td>
                          <td>
                            <span className={`ad-badge ${statusBadgeClass(o.status)}`}>{ORDER_STATUS_LABELS[o.status] || o.status}</span>
                          </td>
                          <td>
                            <span className={`ad-badge ${paymentBadgeClass(o.paymentStatus)}`}>{PAYMENT_STATUS_LABELS[o.paymentStatus] || o.paymentStatus}</span>
                          </td>
                          <td className="ad-muted">{fmtDateTime(o.createdAt)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>

          <div className="ad-card">
            <div className="ad-card-head">
              <div>
                <h2>الأكثر مبيعًا</h2>
                <p>حسب عدد القطع المطلوبة (بدون الطلبات الملغاة)</p>
              </div>
            </div>
            <div className="ad-card-body ad-card-body--flush">
              {data.topProducts.length === 0 ? (
                <div className="ad-empty">لا توجد مبيعات بعد.</div>
              ) : (
                <table className="ad-table">
                  <thead>
                    <tr>
                      <th>المنتج</th>
                      <th>القطع</th>
                      <th>الإيراد (قبل الخصم/الشحن)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.topProducts.map((p, i) => (
                      <tr key={p.productId}>
                        <td>
                          <span className="ad-strong">{i + 1}. {p.name}</span>
                        </td>
                        <td className="ad-num">{p.qty}</td>
                        <td className="ad-num">{egp(p.revenue)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </div>

        <div className="ad-stack">
          <div className="ad-card">
            <div className="ad-card-head">
              <h2>توزيع حالات الطلبات</h2>
            </div>
            <div className="ad-card-body">
              {Object.entries(data.statusCounts)
                .filter(([, count]) => count > 0)
                .sort((a, b) => b[1] - a[1])
                .map(([status, count]) => {
                  const pct = data.totalOrders ? Math.round((count / data.totalOrders) * 100) : 0;
                  return (
                    <div key={status} style={{ marginBottom: 10 }}>
                      <div className="ad-row ad-row--between" style={{ marginBottom: 4, fontSize: 12.5 }}>
                        <span>{ORDER_STATUS_LABELS[status] || status}</span>
                        <b>{count}</b>
                      </div>
                      <div className="ad-progress">
                        <span style={{ width: `${pct}%` }} />
                      </div>
                    </div>
                  );
                })}
              {data.totalOrders === 0 && <div className="ad-empty">لا توجد بيانات.</div>}
            </div>
          </div>

          <div className="ad-card">
            <div className="ad-card-head">
              <div>
                <h2>مخزون منخفض</h2>
                <p>أقل من أو يساوي الحد المسموح</p>
              </div>
              {hasPermission(auth.admin.role, 'inventory.view') && (
                <Link href="/admin/inventory" className="ad-btn ad-btn--sm">المخزون</Link>
              )}
            </div>
            <div className="ad-card-body ad-card-body--flush">
              {data.lowStock.length === 0 ? (
                <div className="ad-empty">كل المقاسات بمخزون جيد.</div>
              ) : (
                <div className="ad-list">
                  {data.lowStock.slice(0, 8).map((s) => (
                    <div className="ad-list-item" key={`${s.productId}-${s.size}`}>
                      <div className="ad-list-main">
                        <b>{s.name}</b>
                        <p>مقاس {s.size} — الحد {s.threshold}</p>
                      </div>
                      <span className={`ad-badge ${s.out ? 'ad-badge--red' : 'ad-badge--amber'}`}>
                        {s.out ? 'نفد المخزون' : `متبقي ${s.stock}`}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
