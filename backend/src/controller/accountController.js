import { createAccount } from "../service/authService.js";
import { queueWelcomeEmail } from "../queue/emailQueue.js";

export const addAccount = async (req, res, next) => {
  try {
    const user = await createAccount(req.body);

    let emailed = false;

    try {
      emailed = await queueWelcomeEmail(user.personalEmail, {
        name: user.name,
        collegeEmail: user.email,
        password: req.body.password
      });
    } catch (queueError) {
      req.log.error({ err: queueError }, "welcome email failed");
    }

    res.locals.createdUserId = String(user.id);

    return res.status(201).json({
      message: emailed
        ? "Account created. The details were sent to the personal email."
        : "Account created. Give the login details to the user yourself.",
      user,
      emailed
    });
  } catch (error) {
    return next(error);
  }
};
