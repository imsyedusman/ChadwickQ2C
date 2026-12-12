export const blockerLabels: Record<string, string> = {
  MISSING_PRICE: 'Supplier returned no usable price',
  CURRENCY_MISMATCH: 'Currency is not AUD',
  QUANTITY_TIER: 'Price is for a quantity other than one',
  GST_INCLUSIVE: 'Price includes GST',
  STALE_OBSERVATION: 'Price is older than 24 hours. Check it again',
  INTENTIONAL_ZERO: 'Cost is deliberately zero. Withdraw the zero-cost decision first',
  COPPER_PRICED: 'Copper-priced item',
  COMPOSITE: 'Composite item',
  FORMULA_PRICED: 'Formula-priced item',
  AUTO_REPRICED_BUSBAR: 'Busbar items reprice from the catalogue automatically',
  GST_UNVERIFIED: 'GST treatment not confirmed by Schneider',
  UOM_UNKNOWN: 'Unit of measure not confirmed',
  ACCOUNT_UNKNOWN: 'Account context not set',
};

export const freshnessLabels = { fresh: 'Fresh', aging: 'Ageing', stale: 'Stale', unknown: 'Not checked' } as const;
export const actionLabels: Record<string, string> = {
  AUTO_APPLY: 'Eligible to apply automatically', NEEDS_APPROVAL: 'Needs approval', MANUAL_ONLY: 'Manual policy', BLOCKED: 'Blocked',
};
export const errorMessages: Record<string, string> = {
  RETENTION_DISABLED: 'Storing supplier prices is not enabled on this server yet. Checks still run, but prices cannot be approved.',
  SUPERSEDED: 'A newer supplier price exists. Reload and review it.',
  STALE_PRICE: 'The catalogue cost changed after you loaded it. Reload and review it.',
  STALE_POLICY: 'This policy changed after you loaded it. Reload and try again.',
  REPLAY_CONFLICT: 'This approval was already submitted with different details.',
  ROLLBACK_CONFLICT: 'A cost has changed since this run. The rollback was cancelled.',
  BLOCKED: 'One or more selected prices are blocked.',
  VERIFICATION_REQUIRED: 'Unconfirmed GST, unit of measure or account context needs a documented reference, such as the written supplier confirmation.',
  ACKNOWLEDGEMENT_REQUIRED: 'Confirm each unverified item before approving.',
  POLICY_NOT_AUTOMATIC: 'The policy does not allow automatic updates.',
  INVALID_POLICY: 'Automatic policies need both thresholds. Thresholds cannot be negative.',
  INVALID_SELECTION: 'Check the references and details, then try again.',
  BUYER_UNAUTHORIZED: 'Schneider does not authorise this buyer. Check the server configuration.',
};
