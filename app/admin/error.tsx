'use client';

import { AdminErrorState, AdminPageHeader } from '@/components/Admin/AdminPrimitives';
import { Button } from '@/components/ui/button';

export default function AdminError({ reset }: { reset: () => void }) {
  return (
    <>
      <AdminPageHeader title="Administration" />
      <AdminErrorState
        title="This page couldn’t load"
        description="Try again, or choose another page from the administration navigation."
        action={<Button type="button" variant="outline" size="sm" onClick={reset} className="mt-2">Try again</Button>}
      />
    </>
  );
}
