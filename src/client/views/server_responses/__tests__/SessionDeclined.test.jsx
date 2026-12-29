import { act, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import SessionDeclined from "../SessionDeclined";
import auth from "../../../authService";
import { toast } from "sonner";

vi.mock("../../../authService", () => ({ default: { get: vi.fn(), post: vi.fn() } }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

async function renderDeclined() {
    await act(async () => {
        render(
            <MemoryRouter initialEntries={["/session-declined?sid=42&tid=7"]}>
                <Routes>
                    <Route path="/session-declined" element={<SessionDeclined />} />
                    <Route path="/" element={<div>Home page</div>} />
                </Routes>
            </MemoryRouter>
        );
    });
}

describe("SessionDeclined", () => {
    beforeEach(() => {
        vi.resetAllMocks();
        auth.get.mockResolvedValue({ data: { tutor_info: [{ tutor_id: 7, tutor_name: "Jane Doe" }] } });
        auth.post.mockResolvedValue({ data: { msg: "Reason saved" } });
    });

    it("fetches the tutor and submits the reason using relative API paths", async () => {
        await renderDeclined();

        expect(auth.get).toHaveBeenCalledWith("/api/tutors/7");

        fireEvent.change(screen.getByPlaceholderText("Write your comment or reschedule message..."), {
            target: { value: "No availability this week" },
        });
        fireEvent.click(screen.getByRole("button", { name: "Submit Comment" }));

        expect(await screen.findByText("Reason saved")).toBeInTheDocument();
        expect(auth.post).toHaveBeenCalledWith(
            "/api/calendar-session/decline/justification/42",
            { message: "No availability this week", tutorName: "Jane Doe" }
        );
        expect(toast.success).toHaveBeenCalledWith("Message sent successfully", { duration: 3000 });
    });

    it("redirects home after a successful submission", async () => {
        await renderDeclined();

        fireEvent.change(screen.getByPlaceholderText("Write your comment or reschedule message..."), {
            target: { value: "Student requested another slot" },
        });
        fireEvent.click(screen.getByRole("button", { name: "Submit Comment" }));

        expect(await screen.findByText("Home page", {}, { timeout: 2500 })).toBeInTheDocument();
    });

    it("blocks empty comments without calling the decline endpoint", async () => {
        await renderDeclined();

        fireEvent.click(screen.getByRole("button", { name: "Submit Comment" }));

        expect(screen.getByText("Message cannot be empty")).toBeInTheDocument();
        expect(auth.post).not.toHaveBeenCalled();
        expect(toast.success).not.toHaveBeenCalled();
    });
});
