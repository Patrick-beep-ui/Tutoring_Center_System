import expressSession from "express-session";

const ONE_HOUR_MS = 1000 * 60 * 60;

export function createSessionOptions({ sessionSecret = process.env.SESSION_SECRET, nodeEnv = process.env.NODE_ENV } = {}) {
    if (!sessionSecret) throw new Error("SESSION_SECRET is not configured");

    return {
        resave: false,
        saveUninitialized: false,
        secret: sessionSecret,
        cookie: {
            httpOnly: true,
            secure: nodeEnv === "production",
            sameSite: "lax",
            path: "/",
            maxAge: ONE_HOUR_MS,
        },
    };
}

export function configureSessionMiddleware(app, options) {
    app.set("trust proxy", 1);
    app.use(expressSession(createSessionOptions(options)));
}
