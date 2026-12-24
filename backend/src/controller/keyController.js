import {
  publishKey,
  getPublicKey,
  getKeyHistory,
  rotateKey,
  saveBackup,
  getBackup
} from "../service/keyService.js";

export const publishMyKey = async (req, res, next) => {
  try {
    const { key, created } = await publishKey(req.user.userId, req.body.publicKey);

    return res.status(created ? 201 : 200).json({ key });
  } catch (error) {
    return next(error);
  }
};

export const getUserKey = async (req, res, next) => {
  try {
    const key = await getPublicKey({ id: req.user.userId, role: req.user.role }, req.params.userId);

    return res.status(200).json({ key });
  } catch (error) {
    return next(error);
  }
};

export const getUserKeyHistory = async (req, res, next) => {
  try {
    const keys = await getKeyHistory(
      { id: req.user.userId, role: req.user.role },
      req.params.userId
    );

    return res.status(200).json({ keys });
  } catch (error) {
    return next(error);
  }
};

export const rotateMyKey = async (req, res, next) => {
  try {
    const result = await rotateKey(req.user.userId, {
      publicKey: req.body.publicKey,
      password: req.body.password
    });

    return res.status(200).json(result);
  } catch (error) {
    return next(error);
  }
};

export const putMyBackup = async (req, res, next) => {
  try {
    const backup = await saveBackup(req.user.userId, req.body.backup);

    return res.status(200).json({ backup });
  } catch (error) {
    return next(error);
  }
};

export const getMyBackup = async (req, res, next) => {
  try {
    const backup = await getBackup(req.user.userId);

    return res.status(200).json({ backup });
  } catch (error) {
    return next(error);
  }
};
