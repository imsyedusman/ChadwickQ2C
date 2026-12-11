export const maxPreviewReferences = 20;

export function parseReferences(input: string): { references: string[]; error: string | null } {
  const references = [...new Set(input.split(/[\s,;]+/).filter(Boolean))];
  const error = !references.length ? 'Enter at least one product reference.'
    : references.length > maxPreviewReferences ? `A preview covers up to ${maxPreviewReferences} references. You entered ${references.length}.`
      : references.some(reference => reference.length > 128) ? 'References can be up to 128 characters.'
        : null;
  return { references, error };
}
