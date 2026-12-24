export const outcomeFor = (status) =>
  status < 400 ? "success" : status === 401 || status === 403 ? "denied" : "failure";

export const audited =
  (
    auditLog,
    { action, targetType = null, targetId = (req) => req.params?.id ?? null, details = () => ({}) }
  ) =>
  (req, res, next) => {
    res.once("finish", () => {
      let extra = {};

      try {
        extra = details(req, res) ?? {};
      } catch {
        extra = {};
      }

      void auditLog.tryRecord({
        actor: { id: req.user?.userId ?? null, role: req.user?.role ?? null, ip: req.ip ?? null },
        action,
        target: targetType ? { type: targetType, id: targetId(req, res) } : null,
        outcome: outcomeFor(res.statusCode),
        details: { status: res.statusCode, ...extra }
      });
    });

    next();
  };
