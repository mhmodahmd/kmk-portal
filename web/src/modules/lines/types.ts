export type HolderType = 'employee' | 'person' | 'department' | 'other' | 'none';
export type Payer = 'company' | 'holder' | 'party';
export type PayMethod = 'direct' | 'recover' | 'allowance' | '';
export type LineStatus = 'active' | 'suspended' | 'cancelled';
export type BillState = 'unpaid' | 'to_recover' | 'done';

export interface Opt { id: string; label: string }
/** مستلم من خارج الموظفين، مسجل في وحدة الخطوط وحدها */
export interface Person { id: string; name: string; phone: string; notes: string; lines: number; due: number }
export interface Party { id: string; name: string; phone: string; notes: string; active: boolean; lines: number; due: number }

export interface LinLookups {
  isManager: boolean; canView: boolean; today: string; month: string;
  kinds: Opt[]; statuses: Opt[]; holderTypes: Opt[]; payers: Opt[]; payMethods: Opt[]; markMethods: Opt[];
  employees: { id: string; name: string; department: string }[];
  people: Person[];
  departments: { id: string; name: string }[];
  parties: Party[];
  settings: { contractNo: string; accountNo: string } | null;
}

export interface LineView {
  id: string; number: string; kind: string; kindLabel: string; plan: string; monthlyFee: number; simNo: string;
  status: LineStatus; statusLabel: string;
  holderType: HolderType; holderTypeLabel: string; holderId: string; holderName: string; holderSince: string; department: string; terminated: boolean;
  payer: Payer; partyId: string; payMethod: PayMethod; payerName: string; payMethodLabel: string;
  startDate: string; commitmentEnd: string; notes: string;
  /** من صفحة الخط وحدها: لم يُسجَّل له مستلم قط */
  unrecorded?: boolean;
}

export interface BillView {
  id: string; lineId: string; number: string; month: string; amount: number; monthlyFee: number;
  holderType: HolderType; holderId: string; holderName: string;
  payer: Payer; partyId: string; payMethod: PayMethod; payerName: string; payMethodLabel: string;
  needsRecovery: boolean; state: BillState; stateLabel: string; locked: boolean;
  paidAt: string; paidMethodLabel: string; paidRef: string; recoveredAt: string; recoveredMethodLabel: string; recoveredRef: string; note: string;
}

export interface MoveView {
  id: string; holderType: HolderType; holderName: string; fromDate: string; toDate: string;
  payer: Payer; partyId: string; payMethod: PayMethod; payerName: string; note: string; byName: string;
}

export interface MineData { employee: boolean; lines: LineView[]; bills: BillView[] }
export interface LineData { line: LineView; moves: MoveView[]; bills: BillView[] }

export interface Totals { count: number; all: number; company: number; holder: number; party: number; unpaid: number; unpaidCount: number; toRecover: number; toRecoverCount: number }
export interface BillsData { month: string; months: string[]; totals: Totals; bills: BillView[]; missing: LineView[] }

export interface Dashboard {
  month: string; months: string[]; totals: Totals; previous: number;
  trend: { month: string; all: number; company: number; holder: number; party: number }[];
  unpaid: { count: number; amount: number }; toRecover: { count: number; amount: number };
  debtors: { key: string; kind: Payer; name: string; count: number; amount: number; allowance: number; months: string[] }[];
  lines: { total: number; active: number; suspended: number; cancelled: number; employees: number };
  alerts: { terminated: LineView[]; unassigned: LineView[]; ending: LineView[]; high: BillView[] };
}

export interface ImportPreview {
  month: string; numberCol: number; amountCol: number; columns: { index: number; label: string; sample: string }[];
  rows: number; invalid: number; total: number;
  matched: { lineId: string; number: string; amount: number; rows: number; holderName: string; payerName: string; existing: number | null; locked: boolean; cancelled: boolean; moved: boolean }[];
  unmatched: { number: string; amount: number; rows: number }[];
  missing: { lineId: string; number: string; holderName: string }[];
  /** من رأس فاتورة زين PDF */
  pdf?: { month: string; contractNo: string; contractMismatch: boolean; periodTotal: number | null; linesTotal: number; unbalanced: string[] };
}

export interface HolderChoice { holderType: HolderType; holderId: string; holderName: string }
export interface PayChoice { payer: Payer; partyName: string; payMethod: PayMethod }
export type RegisterColumn = 'number' | 'holder' | 'usage' | 'pay' | 'fee' | 'sim';

export interface RegisterPreview {
  sheets: { name: string; count: number }[]; sheet: string;
  cols: Record<RegisterColumn, number>; columns: { index: number; label: string; sample: string }[];
  items: { number: string; holderKey: string; payKey: string; usage: string; fee: number; simNo: string; state: 'new' | 'assign' | 'keep' | 'cancelled'; currentHolder: string }[];
  duplicates: string[]; date: string;
  holders: { key: string; count: number; suggest: HolderChoice; similar: string[] }[];
  payments: { key: string; count: number; suggest: PayChoice; known: boolean }[];
}

export interface RegisterResult { added: number; assigned: number; bills: number; people: string[]; parties: string[]; kept: string[] }

export interface ImportResult { month: string; added: number; updated: number; kept: string[]; newLines: number; total: number; unmatched: string[] }
