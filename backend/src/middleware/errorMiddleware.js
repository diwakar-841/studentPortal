export const notFoundHandler = (req, res) => {
  return res.status(404).json({ message: "Route not found" });
};

export const errorHandler = (error, req, res, next) => {
  if (res.headersSent) {
    return next(error);
  }

  let statusCode = Number.isInteger(error.statusCode) ? error.statusCode : 500;
  let message = error.message || "Internal server error";
  let duplicateFields = "";

  if (error.name === "ValidationError") {
    statusCode = 400;
  } else if (error.name === "CastError") {
    statusCode = 400;
    message = "Invalid ID format";
  } else if (error.code === 11000) {
    statusCode = 409;
    message = "A record with that value already exists";
    duplicateFields = Object.keys(error.keyPattern ?? {}).join(", ");
  } else if (error instanceof SyntaxError && error.status === 400 && "body" in error) {
    statusCode = 400;
    message = "Invalid JSON request body";
  } else if (error.name === "JsonWebTokenError" || error.name === "TokenExpiredError") {
    statusCode = 401;
    message = "Invalid or expired token";
  }

  if (duplicateFields) {
    req.log?.warn(
      { duplicateFields, index: error.errmsg?.match(/index: (\S+)/)?.[1] },
      "duplicate key error"
    );

    if (process.env.NODE_ENV === "development") {
      message = `${message} (duplicate field: ${duplicateFields})`;
    }
  }

  if (statusCode >= 500 && process.env.NODE_ENV === "production") {
    message = "Internal server error";
  }

  if (statusCode >= 500) {
    res.err = error;
  }

  return res.status(statusCode).json({ message });
};