export type CashDepositStatus =
  | 'PENDING_CASH_COLLECTION'
  | 'CASH_RECEIVED_AWAITING_APPROVAL'
  | 'APPROVED'
  | 'REJECTED'
  | 'CANCELLED';

export interface CashDepositRegion {
  id: string;
  code: string;
  name: string;
}

export interface CashDepositCentre {
  id: string;
  type: 'DELIVERY_POINT' | 'COLLECTION_CENTRE';
  code: string;
  name: string;
  regionId: string;
  regionName: string;
  streetAddress: string;
  operatingHours: string;
  contactPhone: string;
  establishmentStatus: string;
  active: boolean;
}

export interface CashDepositRequestRecord {
  id: string;
  requestRef: string;
  accountType: 'CUSTOMER' | 'TRADER';
  userId: string;
  customerId: string | null;
  traderId: string | null;
  regionId: string;
  facilityType: 'DELIVERY_POINT' | 'COLLECTION_CENTRE';
  facilityId: string;
  facilityName: string;
  facilityCode: string;
  requestedAmount: string;
  actualAmountReceived: string | null;
  discrepancyFlagged: boolean;
  status: CashDepositStatus | string;
  customerNote: string;
  collectionRef: string;
  collectionNote: string;
  confirmedByStaffCode: string | null;
  confirmedByName: string | null;
  confirmedAt: string | null;
  decidedByStaffCode: string | null;
  decidedByName: string | null;
  decidedByRole: string | null;
  decidedAt: string | null;
  rejectionReason: string;
  refundReconciliationStatus: 'NONE' | 'PENDING_RETURN' | 'RETURNED' | string;
  refundReconciledAt: string | null;
  refundReconciledNote: string;
  ledgerEntryId: string | null;
  walletTransactionRef: string | null;
  createdAt: string;
  updatedAt: string;
  accountHolderName: string;
  accountContactName: string;
  accountContactPhone: string;
  marketId: string;
  regionName: string;
  regionCode: string;
}

export function getCashDepositStatusLabel(status: string): string {
  switch (status) {
    case 'PENDING_CASH_COLLECTION':
      return 'Pending Cash Collection';
    case 'CASH_RECEIVED_AWAITING_APPROVAL':
      return 'Cash Received – Awaiting Final Approval';
    case 'APPROVED':
      return 'Approved – Wallet Credited';
    case 'REJECTED':
      return 'Rejected';
    case 'CANCELLED':
      return 'Cancelled';
    default:
      return status.replace(/_/g, ' ');
  }
}

export function getCashDepositStatusBadgeClass(status: string, dark = false): string {
  if (dark) {
    switch (status) {
      case 'PENDING_CASH_COLLECTION':
        return 'bg-amber-500/15 text-amber-300 border border-amber-500/30';
      case 'CASH_RECEIVED_AWAITING_APPROVAL':
        return 'bg-sky-500/15 text-sky-300 border border-sky-500/30';
      case 'APPROVED':
        return 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30';
      case 'REJECTED':
        return 'bg-rose-500/15 text-rose-300 border border-rose-500/30';
      case 'CANCELLED':
        return 'bg-slate-500/20 text-slate-300 border border-slate-600/40';
      default:
        return 'bg-slate-700 text-slate-200';
    }
  }
  switch (status) {
    case 'PENDING_CASH_COLLECTION':
      return 'bg-amber-50 text-amber-900 border border-amber-200';
    case 'CASH_RECEIVED_AWAITING_APPROVAL':
      return 'bg-sky-50 text-sky-900 border border-sky-200';
    case 'APPROVED':
      return 'bg-emerald-50 text-emerald-900 border border-emerald-200';
    case 'REJECTED':
      return 'bg-rose-50 text-rose-800 border border-rose-200';
    case 'CANCELLED':
      return 'bg-slate-100 text-slate-600 border border-slate-200';
    default:
      return 'bg-slate-100 text-slate-700 border border-slate-200';
  }
}

export function getFacilityTypeLabel(type: string): string {
  return type === 'COLLECTION_CENTRE' ? 'Collection Centre' : 'Delivery Point';
}
