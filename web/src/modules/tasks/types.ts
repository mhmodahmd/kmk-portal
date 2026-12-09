/** أنواع وحدة المهام */
export type TaskStatus = 'todo' | 'doing' | 'review' | 'done' | 'cancelled';
export type Priority = 'urgent' | 'high' | 'normal' | 'low';
/** ما يمكن ربط المهمة به من الحوار (المشروع له حقله الخاص projectId) */
export type LinkType = 'client' | 'custody' | 'employee';

import type { RequestChain } from '../../lib/types';

export interface TaskView extends RequestChain {
  id: string; number: string; title: string; description: string; status: TaskStatus; statusLabel: string;
  priority: Priority; priorityLabel: string; assigneeId: string; assigneeName: string; watchers: { id: string; name: string }[];
  dueDate: string; startDate: string; completedAt: string; overdue: boolean; projectId: string; projectName: string;
  linkedType: '' | 'custody' | 'employee' | 'client' | 'project'; linkedTypeLabel: string; linkedId: string; linkedLabel: string;
  private: boolean;
  /** خطة العمل (docs/11) */
  planId: string; planName: string; sectionId: string; sectionName: string; directDone: boolean;
  performers: { id: string; name: string; external: boolean }[];
  parentId: string; parentTitle: string; parentNumber: string; recurrence: { freq: 'weekly' | 'monthly' } | null; recurrenceLabel: string;
  sortOrder: number; createdBy: string; createdByName: string; createdAt: string; updatedAt: string;
  checklistDone: number; checklistTotal: number; commentsCount: number; filesCount: number; subtasksCount: number;
  mine: boolean; canWork: boolean; canManage: boolean; review?: boolean; nextNumber?: string;
}

export interface CheckItem { id: string; text: string; done: boolean; doneByName: string; doneAt: string }
export interface TaskComment { id: string; kind: 'comment' | 'event'; body: string; byId: string; byName: string; at: string; mentions: string[]; mine: boolean }
export interface TaskFile { id: string; fileName: string; mimeType: string; isImage: boolean; fileSize: number; uploadedByName: string; uploadedAt: string; canDelete: boolean }

export interface TaskDetail {
  task: TaskView; checklist: CheckItem[]; comments: TaskComment[]; files: TaskFile[]; subtasks: TaskView[];
  can: { work: boolean; manage: boolean; remove: boolean; recur: boolean; comment: boolean };
}

export interface Person { id: string; name: string; jobTitle: string }
export interface TaskLookups {
  me: string; people: Person[]; everyone: Person[]; projects: { id: string; name: string }[];
  statuses: { id: TaskStatus; label: string }[]; priorities: { id: Priority; label: string }[]; freqs: { id: string; label: string }[];
  /** خيارات الربط حسب أدوار المستخدم */
  links: Record<LinkType, { id: string; name: string }[]>;
  plans: { id: string; name: string }[];
  isManager: boolean; hasTeam: boolean; drive: boolean; today: string;
}

// ───────── خطط العمل ─────────
export interface PlanStats { total: number; done: number; doing: number; overdue: number; progress: number }
export interface PlanHead {
  id: string; number: string; name: string; description: string; projectId: string; projectName: string; startDate: string; endDate: string;
  managerId: string; managerName: string; memberIds: string[]; review: boolean; archived: boolean; stats: PlanStats; canManage: boolean;
}
export interface PlanExternal { id: string; name: string; jobTitle: string; phone: string; org: string }
export type SlotState = 'planned' | 'doing' | 'done';
export interface PlanDetail {
  plan: PlanHead;
  sections: { id: string; name: string; total: number; done: number }[];
  members: { id: string; name: string; jobTitle: string; active: boolean }[];
  externals: PlanExternal[];
  people: { id: string; name: string; external: boolean; total: number; done: number; overdue: number }[];
  tasks: TaskView[];
  weeks: { key: string; from: string; to: string }[];
  slots: { taskId: string; week: string; state: SlotState; late: boolean }[];
  today: string;
  can: { manage: boolean; remove: boolean };
}
export interface PlanLookups { me: string; users: Person[]; projects: { id: string; name: string }[]; canSetManager: boolean }

/** استيراد خطة من Excel (docs/11) */
export type ImportField = 'title' | 'section' | 'people' | 'status' | 'details' | 'due';
export type ImportStatus = 'todo' | 'doing' | 'done';
export interface ImportPerson { key: string; count: number; suggest: { type: 'user' | 'external'; id: string }; similar: string[] }
export interface ImportPreview {
  sheets: { name: string; count: number }[]; sheet: string;
  columns: { index: number; label: string; sample: string }[]; cols: Record<ImportField, number>;
  unreadDates: number; statuses: Record<ImportStatus, number>;
  sections: { name: string; count: number }[]; people: ImportPerson[];
  tasks: { row: number; section: string; title: string; people: string[]; status: ImportStatus; due: string }[];
}
/** اختيار المستخدم لاسم في الملف */
export interface ImportChoice { type: 'user' | 'external' | 'skip'; id: string }
export interface PlanTemplate { id: string; name: string; description: string; createdAt: string; createdByName: string; sections: number; people: number; tasks: number }
