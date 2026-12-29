import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { useOutletContext } from "react-router-dom";
import { toast } from "sonner";
import auth from "../../authService";

const ScheduleSession = ({ tutor_id, selectedDate, onSubmit }) => {
    const { register, handleSubmit, formState: { errors }, setError, setValue } = useForm({
        mode: "onChange",
        defaultValues: { session_type: "individual" },
    });
    const { user } = useOutletContext();
    const [courses, setCourses] = useState([]);
    const [selectedCourse, setSelectedCourse] = useState("");
    const [sessionType, setSessionType] = useState("individual");
    const [students, setStudents] = useState([]);
    const [participantIds, setParticipantIds] = useState([]);
    const [studentSearch, setStudentSearch] = useState("");
    const [manualKuId, setManualKuId] = useState("");
    const [unregisteredKuId, setUnregisteredKuId] = useState("");
    const [isLoading, setIsLoading] = useState(false);

    useEffect(() => {
        const getFormData = async () => {
            try {
                const [courseResponse, studentResponse] = await Promise.all([
                    auth.get(`/api/courses/${tutor_id}`),
                    auth.get("/api/students"),
                ]);
                const tutorCourses = courseResponse.data.tutor_classes || [];
                setCourses(tutorCourses);
                setStudents(studentResponse.data.students || []);
                if (tutorCourses.length > 0) {
                    setSelectedCourse(tutorCourses[0].course_id);
                    setValue("course", tutorCourses[0].course_id);
                }
            } catch (error) {
                console.error(error);
                toast.error("Unable to load the session form.");
            }
        };

        getFormData();
    }, [setValue, tutor_id]);

    const addParticipant = (kuId) => {
        const normalizedKuId = String(kuId || "").trim();
        if (!normalizedKuId || normalizedKuId === String(user.ku_id)) {
            setManualKuId("");
            return;
        }
        if (participantIds.includes(normalizedKuId)) {
            setError("participants", { message: "This student is already in the group." });
            return;
        }

        const student = students.find((candidate) => String(candidate.student_id) === normalizedKuId);
        if (!student) {
            setUnregisteredKuId(normalizedKuId);
            setManualKuId("");
            return;
        }

        setParticipantIds((current) => [...current, normalizedKuId]);
        setStudentSearch("");
        setManualKuId("");
    };

    const setType = (type, { preserveUnregisteredWarning = false } = {}) => {
        setSessionType(type);
        setValue("session_type", type);
        if (type === "individual") {
            setParticipantIds([]);
        }
        if (!preserveUnregisteredWarning) {
            setUnregisteredKuId("");
        }
    };

    const processData = async (formData) => {
        if (sessionType === "group" && unregisteredKuId) {
            setError("participants", { message: "Use registered participants only, or schedule individually and notify the tutor." });
            return;
        }
        if (sessionType === "group" && participantIds.length === 0) {
            setError("participants", { message: "A group session needs at least one additional registered student." });
            return;
        }
        if (unregisteredKuId && !formData.group_note?.trim()) {
            setError("group_note", { message: "Add a note for the tutor before scheduling individually." });
            return;
        }

        const groupNotice = unregisteredKuId
            ? `Group session requested with unregistered participant ${unregisteredKuId}. ${formData.group_note.trim()}`
            : "";
        const payload = {
            ...formData,
            session_type: sessionType,
            student_id: user.ku_id,
            created_by: user.user_id,
            session_topics: [formData.session_topics, groupNotice].filter(Boolean).join("\n\n"),
        };
        delete payload.group_note;
        if (sessionType === "group") {
            payload.student_ids = [user.ku_id, ...participantIds];
        }

        setIsLoading(true);
        try {
            await auth.post(`/api/calendar-session/${tutor_id}`, payload);
            onSubmit?.();
            toast.success("Session request sent successfully!", { duration: 3000 });
        } catch (error) {
            console.error(error);
            toast.error(error.response?.data?.error || "Unable to schedule the session.");
        } finally {
            setIsLoading(false);
        }
    };

    const searchResults = students.filter((student) => {
        const search = studentSearch.trim().toLowerCase();
        return search && !participantIds.includes(String(student.student_id)) && String(student.student_id) !== String(user.ku_id)
            && `${student.student_name} ${student.student_id}`.toLowerCase().includes(search);
    }).slice(0, 6);

    return (
        <form onSubmit={handleSubmit(processData)} className="flex w-full flex-col [&_section]:mb-4 [&_section]:flex [&_section]:shrink-0 [&_section]:flex-col [&_label]:mb-1.5 [&_label]:text-sm [&_label]:font-semibold [&_label]:text-[var(--black)] [&_input]:w-full [&_input]:rounded-lg [&_input]:border [&_input]:border-[var(--gray)] [&_input]:bg-white [&_input]:px-3.5 [&_input]:py-2.5 [&_input]:text-[0.95rem] [&_input:focus]:border-[var(--blue)] [&_input:focus]:outline-none [&_select]:w-full [&_select]:rounded-lg [&_select]:border [&_select]:border-[var(--gray)] [&_select]:bg-white [&_select]:px-3.5 [&_select]:py-2.5 [&_select]:text-[0.95rem] [&_select:focus]:border-[var(--blue)] [&_select:focus]:outline-none [&_textarea]:w-full [&_textarea]:rounded-lg [&_textarea]:border [&_textarea]:border-[var(--gray)] [&_textarea]:px-3.5 [&_textarea]:py-2.5 [&_textarea]:text-[0.95rem] [&_textarea:focus]:border-[var(--blue)] [&_textarea:focus]:outline-none">
            <h1 className="mb-4 shrink-0 text-center text-xl font-semibold text-[var(--blue)]">Schedule Session</h1>
            <input type="hidden" {...register("student_id")} value={user.ku_id} />
            <input type="hidden" {...register("created_by")} value={user.user_id} />

            <section>
                <label>Session Type</label>
                <div className="flex gap-4">
                    <label className="flex items-center gap-2"><input type="radio" checked={sessionType === "individual"} onChange={() => setType("individual")} /> Individual</label>
                    <label className="flex items-center gap-2"><input type="radio" checked={sessionType === "group"} onChange={() => setType("group")} /> Group</label>
                </div>
            </section>

            {sessionType === "group" && (
                <section>
                    <label>Group Participants</label>
                    <p className="mb-2 text-sm text-[var(--dark-gray)]">You are the requesting student and will always be included in this group.</p>
                    <div className="mb-2 rounded-lg border border-[var(--blue)] bg-blue-50 px-3 py-2 text-sm">{user.first_name} {user.last_name} ({user.ku_id})</div>
                    {participantIds.map((studentId) => {
                        const student = students.find((candidate) => String(candidate.student_id) === studentId);
                        return <div key={studentId} className="mb-2 flex items-center justify-between rounded-lg border border-[var(--gray)] px-3 py-2 text-sm"><span>{student ? `${student.student_name} (${studentId})` : studentId}</span><button type="button" className="rounded bg-red-500 px-2 py-1 text-white" onClick={() => setParticipantIds((current) => current.filter((id) => id !== studentId))}>Remove</button></div>;
                    })}
                    <input value={studentSearch} onChange={(event) => setStudentSearch(event.target.value)} placeholder="Search registered students by name or KU ID" />
                    {searchResults.length > 0 && <div className="mb-2 max-h-36 overflow-y-auto rounded-lg border border-[var(--gray)] bg-white">{searchResults.map((student) => <button key={student.student_id} type="button" className="block w-full px-3 py-2 text-left text-sm hover:bg-gray-100" onClick={() => addParticipant(student.student_id)}>{student.student_name} ({student.student_id})</button>)}</div>}
                    <div className="flex gap-2"><input value={manualKuId} onChange={(event) => setManualKuId(event.target.value)} placeholder="Enter KU ID manually" /><button type="button" className="rounded-lg bg-[var(--blue)] px-3 text-sm font-semibold text-white" onClick={() => addParticipant(manualKuId)}>Add</button></div>
                    {errors.participants && <span className="mt-1 text-sm text-red-600">{errors.participants.message}</span>}
                    {unregisteredKuId && <div className="mt-3 rounded-lg border border-amber-400 bg-amber-50 p-3 text-sm text-amber-900"><p><strong>{unregisteredKuId}</strong> is not registered. Group sessions require every participant to be in the system for feedback and follow-up.</p><button type="button" className="mt-2 rounded bg-amber-600 px-3 py-1.5 font-semibold text-white" onClick={() => setType("individual", { preserveUnregisteredWarning: true })}>Schedule as individual instead</button></div>}
                </section>
            )}

            {unregisteredKuId && sessionType === "individual" && <section><label>Note for the Tutor</label><p className="mb-2 text-sm text-[var(--dark-gray)]">Explain that this was intended as a group session. The tutor can coordinate with the department or update the session later.</p><textarea rows="3" {...register("group_note")} placeholder="Example: This session was requested for me and a friend who is not registered yet." />{errors.group_note && <span className="mt-1 text-sm text-red-600">{errors.group_note.message}</span>}</section>}

            <section>
                <label>Course</label>
                <select {...register("course")} value={selectedCourse} onChange={(event) => setSelectedCourse(event.target.value)}>
                    {courses.map((course) => <option value={course.course_id} key={course.course_id}>{course.course_name}</option>)}
                </select>
            </section>
            <input type="hidden" {...register("session_date")} value={selectedDate} />
            <section>
                <label>Start Time</label>
                <input type="time" {...register("session_time", { required: "Start time is required" })} />
                {errors.session_time && <span className="mt-1 text-sm text-red-600">{errors.session_time.message}</span>}
            </section>
            <section>
                <label>Session Hours</label>
                <input type="number" min="0.25" step="0.25" {...register("session_hours", { required: "Session hours are required", min: { value: 0.25, message: "Session hours must be greater than zero" } })} />
                {errors.session_hours && <span className="mt-1 text-sm text-red-600">{errors.session_hours.message}</span>}
            </section>
            <section>
                <label>Topics to be discussed</label>
                <textarea cols="30" rows="5" {...register("session_topics")} />
            </section>
            <section><button type="submit" disabled={isLoading} className="min-w-[100px] cursor-pointer rounded-lg border-0 bg-[var(--blue)] px-5 py-2.5 text-sm font-semibold text-[var(--white)] transition-all hover:-translate-y-px hover:bg-[var(--yellow)] hover:text-[var(--black)] disabled:cursor-not-allowed disabled:opacity-60">{isLoading ? "Sending..." : "Submit"}</button></section>
        </form>
    );
};

export default ScheduleSession;
