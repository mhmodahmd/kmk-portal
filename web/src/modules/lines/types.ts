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
/** ما على الخط لزين الآن: متأخرات ما قبل آخر شهر (السالب رصيد للشركة)، وغير المسدد من رسوم آخر شهر، ومجموعهما */
export interface ZainBalance { arrears: number; current: number; due: number; stated: string }
/** رصيد الخط عند زين في شهر: متأخراته قبله وما دُفع خلاله */
export interface StatementView { month: string; arrears: number; received: number; manual: boolean }
export interface LineData { line: LineView; moves: MoveView[]; bills: BillView[]; zain: ZainBalance | null; statements: StatementView[] }

export interface ArrearsRow {
  lineId: string; number: string; status: LineStatus; holderType: HolderType; holderName: string; payerName: string;
  arrears: number; current: number; due: number; late: number; since: string; stated: string; manual: boolean;
}
export interface PaymentRow { lineId: string; number: string; holderType: HolderType; holderName: string; month: string; received: number; manual: boolean }
export interface ArrearsData {
  month: string; totals: { arrears: number; count: number; credit: number; current: number; due: number; received: number };
  rows: ArrearsRow[]; payments: PaymentRow[];
}

export interface Totals { count: number; all: number; company: number; holder: number; party: number; unpaid: number; unpaidCount: number; toRecover: number; toRecoverCount: number }
export interface BillsData { month: string; months: string[]; totals: Totals; bills: BillView[]; missing: LineView[] }

export interface Dashboard {
  month: string; months: string[]; totals: Totals; previous: number; arrears: { count: number; amount: number };
  trend: { month: string; all: number; company: number; holder: number; party: number }[];
  unpaid: { count: number; amount: number }; toRecover: { count: number; amount: number };
  debtors: { key: string; kind: Payer; name: string; count: number; amount: number; allowance: number; months: string[] }[];
  lines: { total: number; active: number; suspended: number; cancelled: number; employees: number };
  alerts: { terminated: LineView[]; unassigned: LineView[]; ending: LineView[]; high: BillView[] };
}

export interface ImportPreview {
  month: string; numberCol: number; amountCol: number; columns: { index: number; label: string; sample: string }[];
  rows: number; invalid: number; total: number;
  matched: { lineId: string; number: string; amount: number; rows: number; holderName: string; payerName: string; existing: number | null; locked: boolean; cancelled: boolean; moved: boolean; arrears?: number; received?: number }[];
  unmatched: { number: string; amount: number; rows: number }[];
  missing: { lineId: string; number: string; holderName: string }[];
  /** من رأس فاتورة زين PDF */
  pdf?: {
    month: string; contractNo: string; contractMismatch: boolean; periodTotal: number | null; linesTotal: number; unbalanced: string[];
    /** متأخرات الخطوط، ورصيد الشركة، وما استلمته زين، وما سيُعلَّم مسدداً أو يُلغى تعليمه عند الحفظ */
    arrears: number; credit: number; received: number; settle: number; settleAmount: number; unsettle: number;
  };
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

export interface ImportResult { month: string; added: number; updated: number; kept: string[]; newLines: number; total: number; settled: number; unmatched: string[] }
