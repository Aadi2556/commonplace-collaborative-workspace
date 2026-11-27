"use client";

import type { FormEvent } from "react";

export default function DeleteDocumentForm({
  action,
  documentId,
  title,
}: {
  action: (formData: FormData) => Promise<void>;
  documentId: string;
  title: string;
}) {
  function confirmDeletion(event: FormEvent<HTMLFormElement>) {
    if (!window.confirm(`Delete "${title}"? This cannot be undone.`)) {
      event.preventDefault();
    }
  }

  return (
    <form action={action} onSubmit={confirmDeletion}>
      <input type="hidden" name="documentId" value={documentId} />
      <button className="danger-button" type="submit">Delete document</button>
    </form>
  );
}
