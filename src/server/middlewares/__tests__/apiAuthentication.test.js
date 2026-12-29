// @vitest-environment node
import express from "express";
import request from "supertest";
import passport from "passport";
import { Strategy, ExtractJwt } from "passport-jwt";
import jwt from "jsonwebtoken";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ query: vi.fn(), model: vi.fn(), sendEmail: vi.fn() }));
vi.mock("../../connection.js", () => ({ default: {
    query: mocks.query,
    define: () => ({ findAll: mocks.model, findOne: mocks.model, findByPk: mocks.model,
        create: mocks.model, update: mocks.model, destroy: mocks.model, belongsTo: vi.fn(),
        hasMany: vi.fn(), belongsToMany: vi.fn(), hasOne: vi.fn() }),
} }));
vi.mock("../../models/associations.js", () => ({}));
vi.mock("../../mail.js", () => ({
    sendEmail: mocks.sendEmail, sendFeedbackEmail: mocks.sendEmail,
    sendSessionCancelationEmail: mocks.sendEmail, sendSessionRequestEmail: mocks.sendEmail,
    sendSessionReassignedFromEmail: mocks.sendEmail, sendSessionReassignedToEmail: mocks.sendEmail,
}));

import api from "../../api.js";
import apiAuthentication from "../apiAuthentication.js";

const secret = "api-authentication-test-only-secret";
const user = { user_id: 1, email: "user@example.test", role: "student" };
passport.use(new Strategy({ jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(), secretOrKey: secret },
    (payload, done) => done(null, payload.email === user.email ? user : false)));

function app(router = api) {
    const server = express();
    server.use(passport.initialize());
    server.use("/api", router);
    return server;
}

const privateRoutes = [
    ["get", "/users"], ["get", "/users/1"], ["put", "/users/1"],
    ["put", "/users/1/courses"], ["get", "/users/1/KU1"],
    ["get", "/terms"], ["post", "/terms"], ["get", "/terms/current"],
    ["put", "/terms/1/set-current"], ["post", "/terms/1/copy-from/2"], ["delete", "/terms/1"],
    ["post", "/majors"], ["put", "/majors/1"], ["delete", "/majors/1"],
    ["get", "/comments/1"], ["post", "/comments/1"], ["delete", "/comments/1/2"],
    ["get", "/sessions"], ["get", "/sessions/1"], ["get", "/sessions/session/1"],
    ["put", "/sessions/session/1"], ["patch", "/sessions/session/1"], ["delete", "/sessions/session/1"],
    ["get", "/sessions/session_details/1"], ["get", "/sessions/session_status/1"],
    ["get", "/sessions/session_status/1/true"], ["get", "/sessions/1/2"], ["post", "/sessions/1/2"],
    ["get", "/tutors"], ["post", "/tutors"], ["put", "/tutors/1/courses"], ["get", "/tutors/user/1"],
    ["get", "/schedules"], ["get", "/schedules/1"], ["put", "/schedules/1"], ["delete", "/schedules/1"],
    ["get", "/courses"], ["post", "/courses"], ["get", "/courses/1"], ["get", "/courses/user/1"],
    ["get", "/courses/semester/1"], ["get", "/courses/catalog"],
    ["post", "/courses/1/roster/1"], ["delete", "/courses/1/roster/1"],
    ["get", "/calendar-session/1"], ["post", "/calendar-session/1"], ["post", "/calendar-session"],
    ["get", "/feedback"], ["post", "/send-email"], ["get", "/system"], ["get", "/auth"],
    ...["", "/major-sessions", "/sessions", "/tutors", "/students", "/majors", "/top-tutors"].map(path => ["get", `/report${path}`]),
    ["get", "/alerts"], ["get", "/alerts/evaluate"], ["put", "/alerts/1/read"],
    ["get", "/announcements"], ["post", "/announcements"], ["put", "/announcements/1"], ["delete", "/announcements/1"],
    ["get", "/profile-images/1"], ["post", "/profile-images/1"], ["post", "/uploadProfilePic/student/1"],
];

beforeEach(() => vi.resetAllMocks());

describe("real API authentication boundary", () => {
    it.each(privateRoutes)("rejects anonymous %s %s before handlers run", async (method, path) => {
        await request(app())[method](`/api${path}`).expect(401);
        expect(mocks.query).not.toHaveBeenCalled();
        expect(mocks.model).not.toHaveBeenCalled();
        expect(mocks.sendEmail).not.toHaveBeenCalled();
    });

    it.each([
        "not-a-token",
        jwt.sign({ email: user.email }, secret, { expiresIn: -1 }),
        jwt.sign({ email: user.email }, "incorrect-signing-secret"),
        jwt.sign({ email: "deleted@example.test" }, secret),
    ])("rejects invalid, expired or unknown-user credentials (%#)", async token => {
        await request(app()).post("/api/send-email").set("Authorization", `Bearer ${token}`).expect(401);
        expect(mocks.sendEmail).not.toHaveBeenCalled();
    });

    it("allows an authenticated request through to the existing handler", async () => {
        mocks.model.mockResolvedValue([]);
        mocks.query.mockResolvedValue([[], {}]);
        await request(app()).get("/api/terms")
            .set("Authorization", `Bearer ${jwt.sign({ email: user.email }, secret)}`).expect(200);
        expect(mocks.model).toHaveBeenCalled();
    });
});

describe("explicit public workflow exceptions", () => {
    const router = express.Router();
    router.use(apiAuthentication);
    router.use((_req, res) => res.sendStatus(204));

    it.each([
        ["get", "/majors"], ["get", "/majors/?signup=1"], ["head", "/majors"],
        ["get", "/courses/major/1"], ["get", "/tutors/1"],
        ["get", "/calendar-session/accept/1?token=action-token"],
        ["get", "/calendar-session/decline/1?token=action-token"],
        ["post", "/calendar-session/decline/justification/1"], ["post", "/feedback"],
    ])("preserves public %s %s", async (method, path) => {
        await request(app(router))[method](`/api${path}`).expect(204);
    });

    it.each([
        ["post", "/courses/major/1"], ["delete", "/tutors/1"],
        ["get", "/majors/private"], ["get", "/feedback"],
        ["get", "/future-route"], ["get", "/tutors/user/1"],
    ])("does not exempt other methods, subpaths or future routes: %s %s", async (method, path) => {
        await request(app(router))[method](`/api${path}`).expect(401);
    });
});
