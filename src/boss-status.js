export const progressNames = {
  opening: '正在开聊',
  greeted: '已打招呼',
  waiting: '等待同意',
  existing: '已有沟通',
  closed: '已下线',
  review: '请核对',
  resumeReview: '附件待核对',
  sendingResume: '发送附件中',
  resumeSent: '简历已发送',
}
export const canCheck = (r) => ['greeted', 'waiting', 'existing', 'resumeReview'].includes(r?.status)
