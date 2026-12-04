// Actions the activity log used to keep under their code name ("scheduleMessageAction"), now in words. Kept apart from
// lib/audit.ts so Pulse can read old log lines the same way as new ones (and pair them), without the server-only code.
export const LATE_LABELS: Record<string, string> = {
  approveQuietAction: "Approved a payslip without emailing it", cancelScheduledAction: "Cancelled a scheduled message", cancelTrainingAction: "Cancelled a training",
  checkRoutesAction: "Checked a payslip's mileage routes", extendStayAction: "Extended a stay", finishEarlyAction: "Ended a stay early", parkTodo: "Parked a to-do",
  removeMistakeAction: "Removed a booking made by mistake", requestFollowupSetupAction: "Asked the office to add a follow-up dog", resendInvitesAction: "Sent client invites again",
  scheduleMessageAction: "Scheduled a message", sendHandoverTestAction: "Sent a handover test email", setDeductedAction: "Marked a missed form's deduction on a payslip", setRunDatesAction: "Changed a pay run's dates"
};
