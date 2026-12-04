import { ApiError } from "../utils/Apierror.js";

const errorHandler = (err, req, res, _next) => {
    if (err.code === "LIMIT_FILE_SIZE") {
        return res.status(400).json({
            success: false,
            message: "File exceeds the 150MB upload limit."
        });
    }

    if (err.type === "entity.too.large" || err.status === 413) {
        return res.status(413).json({
            success: false,
            message: "Request payload too large."
        });
    }

    if (err instanceof ApiError) {
        return res.status(err.statuscode).json({
            success: false,
            message: err.message,
            errors: err.errors
        });
    }

    const isProd = process.env.NODE_ENV === "production";
    return res.status(500).json({
        success: false,
        message: isProd ? "Internal Server Error" : (err.message || "Internal Server Error")
    });
};

export { errorHandler };
