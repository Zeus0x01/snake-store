import { redirect } from 'next/navigation';

export default function AdminHeroShortcutPage() {
  redirect('/admin/content?section=hero');
}
