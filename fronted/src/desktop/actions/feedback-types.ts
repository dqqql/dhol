export type FeedbackItem = { id: string; category: 'bug' | 'feature' | 'ux'; title: string; content: string; authorName: string; status: 'pending' | 'in_progress' | 'done' | 'rejected'; createdAt: string; replies: Array<{ id: string; authorLabel: string; content: string; createdAt: string }> }
export const FEEDBACK_STATUS_LABELS: Record<FeedbackItem['status'], string> = { pending: '待处理', in_progress: '处理中', done: '已完成', rejected: '已拒绝' }
export const FEEDBACK_CATEGORY_LABELS: Record<FeedbackItem['category'], string> = { bug: '问题反馈', feature: '功能建议', ux: '使用体验' }
