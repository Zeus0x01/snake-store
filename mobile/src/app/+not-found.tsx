import { useRouter } from 'expo-router';
import React from 'react';

import { Button, EmptyState, PageHeader, Screen } from '@/components/ui';

export default function NotFoundScreen() {
  const router = useRouter();
  return (
    <Screen>
      <PageHeader kicker="SNAKE / 404" title="الصفحة غير موجودة" />
      <EmptyState title="هذا المسار غير متاح" message="ارجع إلى لوحة التحكم للمتابعة." actionLabel="العودة" onAction={() => router.replace('/')} />
      <Button label="رجوع" variant="ghost" onPress={() => router.back()} />
    </Screen>
  );
}
