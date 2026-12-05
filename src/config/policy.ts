export const CONTRIBUTION_POLICY_VERSION = '2026-12-05-draft-v1';

export const CONTRIBUTION_ACKNOWLEDGEMENT_TEXT =
  'I understand that my payment is a voluntary contribution made to support the selected creator and the Gratilo platform. ' +
  'I confirm that I am making this contribution voluntarily and authorize the payment. ' +
  'I understand that contributions are generally non-refundable, except where refunds are required by applicable law, payment-provider rules, or where a payment was unauthorized or incorrectly processed.';

export const CONTRIBUTION_CHECKBOX_LABEL =
  'I have read and understood the contribution acknowledgement and refund policy.';

export interface PolicySection {
  title: string;
  body: string;
}

export const CONTRIBUTION_POLICY_SECTIONS: PolicySection[] = [
  {
    title: '1. Voluntary Creator Contributions',
    body: 'Payments processed on Gratilo are voluntary appreciation contributions intended to support the selected creator and operate the Gratilo platform. Contributions do not represent a purchase of physical goods, investment returns, or equity.',
  },
  {
    title: '2. Authorization & Payment Processing',
    body: 'All payments are processed centrally through Gratilo’s authorized payment partners (such as Paystack and PayPal). By confirming checkout, you authorize the selected payment provider to charge the displayed amount and currency.',
  },
  {
    title: '3. Non-Refundable Policy & Statutory Exceptions',
    body: 'Because contributions are voluntary and attributed immediately upon verification, completed contributions are generally non-refundable. However, refunds or reversals are honored where required by applicable law, payment-provider rules, or where a transaction is verified to be unauthorized, duplicated, or incorrectly processed.',
  },
  {
    title: '4. Support & Dispute Resolution',
    body: 'If you believe a payment was processed in error or without your authorization, contact hello@gratilo.co.ke with your transaction reference (e.g., GRT-...) so our team can investigate and coordinate with the payment processor.',
  },
];
