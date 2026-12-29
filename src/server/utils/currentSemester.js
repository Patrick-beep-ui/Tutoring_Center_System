import Semester from "../models/Semester.js";

export async function getCurrentSemesterId(options = {}) {
    const current = await Semester.findOne({ ...options, where: { is_current: true } });
    if (!current) {
        throw new Error('No current semester is set');
    }
    return current.semester_id;
}

export async function resolveSemesterId(requested, options = {}) {
    if (requested) {
        return Number(requested);
    }
    return getCurrentSemesterId(options);
}
