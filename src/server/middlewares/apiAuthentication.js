import passport from "passport";

// Paths are relative to /api. Keep public workflows explicit by method and path;
// never exempt an entire resource router (its writes must remain private).
const publicRoutes = [
    ["GET", /^\/majors\/?$/i], // Signup catalog
    ["GET", /^\/courses\/major\/[^/]+\/?$/i], // Signup course selector
    ["GET", /^\/tutors\/\d+\/?$/i], // Public decline page
    ["GET", /^\/calendar-session\/(accept|decline)\/[^/]+\/?$/i], // Action-token validation in service
    ["POST", /^\/calendar-session\/decline\/justification\/[^/]+\/?$/i],
    ["POST", /^\/feedback\/?$/i],
];

const authenticate = passport.authenticate("jwt", { session: false });

export default function apiAuthentication(req, res, next) {
    // Express serves HEAD through GET handlers as well.
    const method = req.method === "HEAD" ? "GET" : req.method;
    if (publicRoutes.some(([allowedMethod, path]) => method === allowedMethod && path.test(req.path))) {
        return next();
    }
    return authenticate(req, res, next);
}
