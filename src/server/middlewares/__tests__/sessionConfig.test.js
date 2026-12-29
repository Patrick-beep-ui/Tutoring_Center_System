// @vitest-environment node
import express from "express";
import expressSession from "express-session";
import request from "supertest";
import { afterEach, describe, expect, it, vi } from "vitest";
import { configureSessionMiddleware, createSessionOptions } from "../sessionConfig.js";
import { createRateLimiter } from "../rateLimiters.js";

function createSessionApp({ sessionSecret, nodeEnv, store }) {
    const app = express();
    if (store) {
        // Share data across instances to isolate cookie signature validation.
        app.use(expressSession({ ...createSessionOptions({ sessionSecret, nodeEnv }), store }));
    } else {
        configureSessionMiddleware(app, { sessionSecret, nodeEnv });
    }
    app.get("/set", (req, res) => {
        req.session.name = "tutor@example.test";
        res.json({ ok: true });
    });
    app.get("/whoami", (req, res) => {
        res.json({ name: req.session.name ?? null });
    });
    return app;
}

afterEach(() => vi.unstubAllEnvs());

describe("sessionConfig", () => {
    it("throws a clear error when SESSION_SECRET is missing", () => {
        expect(() => createSessionOptions({ sessionSecret: "", nodeEnv: "test" })).toThrow("SESSION_SECRET is not configured");
        vi.stubEnv("SESSION_SECRET", "");
        expect(() => createSessionOptions()).toThrow("SESSION_SECRET is not configured");
    });

    it("builds secure cookies in production and plain cookies in development", () => {
        const prod = createSessionOptions({ sessionSecret: "prod-secret", nodeEnv: "production" });
        expect(prod).toEqual({
            resave: false,
            saveUninitialized: false,
            secret: "prod-secret",
            cookie: { httpOnly: true, secure: true, sameSite: "lax", path: "/", maxAge: 3600000 },
        });

        const dev = createSessionOptions({ sessionSecret: "dev-secret", nodeEnv: "development" });
        expect(dev.cookie.secure).toBe(false);
        expect(dev.secret).toBe("dev-secret");
    });

    it("sets trust proxy to one hop and issues Secure HttpOnly SameSite=Lax cookies behind HTTPS proxy in production", async () => {
        const app = createSessionApp({ sessionSecret: "prod-env-secret", nodeEnv: "production" });
        expect(app.get("trust proxy")).toBe(1);

        const agent = request.agent(app);
        const setResponse = await agent.get("/set").set("X-Forwarded-Proto", "https");
        expect(setResponse.status).toBe(200);

        const setCookie = setResponse.headers["set-cookie"][0];
        expect(setCookie).toContain("connect.sid=");
        expect(setCookie).toContain("Secure");
        expect(setCookie).toContain("HttpOnly");
        expect(setCookie).toContain("SameSite=Lax");
        expect(setCookie).toContain("Path=/");

        // Supertest uses HTTP internally, so its cookie jar will not resend Secure cookies.
        const whoAmI = await request(app).get("/whoami")
            .set("X-Forwarded-Proto", "https")
            .set("Cookie", setCookie.split(";")[0]);
        expect(whoAmI.body).toEqual({ name: "tutor@example.test" });
    });

    it("omits the Secure flag outside production", async () => {
        const app = createSessionApp({ sessionSecret: "dev-env-secret", nodeEnv: "development" });
        const res = await request(app).get("/set");

        const setCookie = res.headers["set-cookie"][0];
        expect(setCookie).toContain("connect.sid=");
        expect(setCookie).not.toContain("Secure");
        expect(setCookie).toContain("HttpOnly");
        expect(setCookie).toContain("SameSite=Lax");
    });

    it("signs cookies with the configured SESSION_SECRET and rejects cookies signed with another secret", async () => {
        const store = new expressSession.MemoryStore();
        const appA = createSessionApp({ sessionSecret: "first-secret", nodeEnv: "development", store });
        const appSameSecret = createSessionApp({ sessionSecret: "first-secret", nodeEnv: "development", store });
        const appOtherSecret = createSessionApp({ sessionSecret: "second-secret", nodeEnv: "development", store });

        const setResponse = await request(appA).get("/set");
        const cookiePair = setResponse.headers["set-cookie"][0].split(";")[0];

        const sameSecretResponse = await request(appSameSecret).get("/whoami").set("Cookie", cookiePair);
        expect(sameSecretResponse.body).toEqual({ name: "tutor@example.test" });

        const otherSecretResponse = await request(appOtherSecret).get("/whoami").set("Cookie", cookiePair);
        expect(otherSecretResponse.body).toEqual({ name: null });
    });

    it("passes express-rate-limit v8 validations behind a proxy with X-Forwarded-For", async () => {
        const app = express();
        configureSessionMiddleware(app, { sessionSecret: "rate-limit-secret", nodeEnv: "production" });
        app.get("/limited", createRateLimiter({ windowMs: 60_000, limit: 2 }), (_req, res) => res.sendStatus(204));

        await request(app)
            .get("/limited")
            .set("X-Forwarded-For", "203.0.113.10")
            .set("X-Forwarded-Proto", "https")
            .expect(204);
    });
});
