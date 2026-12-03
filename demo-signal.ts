import { createInterface } from "node:readline/promises";
import { BACKGROUND_CONTEXT } from "@earendil-works/chord/context";
import { obj, str } from "@earendil-works/pi-schema";
import {
	AssistantEntry,
	createRegistry,
	defineExtension,
	defineSignal,
	defineTask,
	defineTool,
	Harness,
	MemoryStorage,
	type TaskId,
} from "@earendil-works/pi-durable";
import { models, PROVIDER_ID } from "./demo-provider-models.ts";

const context = BACKGROUND_CONTEXT;
const DAY = 24 * 60 * 60 * 1000;

const fmt = (ms: number) => `${Math.floor(ms / 60000)} phút ${Math.round((ms % 60000) / 1000)} giây`;

// ---------- 1. Signal: "họp xong" gửi từ bên ngoài vào task đang bấm giờ ----------
export const MeetingEnded = defineSignal({ name: "app.meeting-ended", version: 1, schema: obj({}) });

// ---------- 2. Task bấm giờ ----------
// start: ghi giờ bắt đầu vào checkpoint rồi ngủ chờ signal (không giữ process, sống qua restart).
// finished: dậy khi có signal, tính tổng thời gian = bây giờ - giờ bắt đầu.
type MeetingState = { phase: "start" } | { phase: "finished"; startedAt: number };
export const MeetingTimer = defineTask<{ title: string }, MeetingState, { durationMs: number } | null>({
	name: "app.meeting-timer",
	version: 1,
	initial: () => ({ phase: "start" }),
	phases: {
		start: (task, runtime, taskContext) => {
			const startedAt = runtime.now();
			console.log(`▶️  Bắt đầu họp "${task.input.title}"`);
			return runtime.commit(
				() => ({
					status: "sleeping",
					signals: [MeetingEnded.key("end")],
					until: runtime.now() + DAY, // phòng khi quên báo họp xong: dậy sau 1 ngày
					checkpoint: { phase: "finished", startedAt },
				}),
				taskContext,
			);
		},
		finished: async (task, runtime, taskContext) => {
			const state = await runtime.readSignal(MeetingEnded, "end", taskContext);
			if (state?.kind !== "value") {
				console.log("⏰ Hết hạn mà chưa ai báo họp xong");
				await runtime.commit(() => ({ status: "terminal", outcome: { status: "completed", result: null } }), taskContext);
				return;
			}
			const durationMs = runtime.now() - task.state.checkpoint.startedAt;
			console.log(`⏹️  Họp "${task.input.title}" kết thúc. Tổng thời gian: ${fmt(durationMs)}`);
			await runtime.commit(() => ({ status: "terminal", outcome: { status: "completed", result: { durationMs } } }), taskContext);
		},
	},
	abort: (_task, runtime, taskContext) =>
		runtime.commit(() => ({ status: "terminal", outcome: { status: "aborted" } }), taskContext),
});

// ---------- 3. Hai tool ----------
// Host giữ taskId của cuộc họp đang diễn ra (README: "whatever shows the question keeps the task ID").
let meetingTaskId: TaskId<{ durationMs: number } | null> | undefined;

// Tool 1: bắt đầu họp → TẠO task bấm giờ. Scheduler lo việc chạy.
export const startMeeting = defineTool({
	name: "start_meeting",
	description: "Bắt đầu tính giờ một cuộc họp. Dùng khi người dùng nói họ bắt đầu họp.",
	parameters: obj({ title: str() }),
	execute: async (args, api, toolContext) => {
		if (meetingTaskId !== undefined) return { output: [{ type: "text", text: "Đang có một cuộc họp diễn ra rồi." }], isError: true };
		meetingTaskId = await api.commit(
			(tx) => tx.createTask(MeetingTimer, { title: args.title }, { ownership: { kind: "conversation" }, background: true }),
			toolContext,
		);
		return { output: [{ type: "text", text: `Đã bắt đầu tính giờ họp "${args.title}".` }] };
	},
});

// Tool 2: họp xong → gửi signal để task kết thúc (tx.signal trong api.commit).
export const endMeeting = defineTool({
	name: "end_meeting",
	description: "Kết thúc cuộc họp đang tính giờ. Dùng khi người dùng nói họp xong.",
	parameters: obj({}),
	execute: async (_args, api, toolContext) => {
		if (meetingTaskId === undefined) return { output: [{ type: "text", text: "Chưa có cuộc họp nào đang diễn ra." }], isError: true };
		const taskId = meetingTaskId;
		const result = await api.commit((tx) => tx.signal(taskId, MeetingEnded, "end", {}), toolContext);
		return { output: [{ type: "text", text: `Đã báo họp xong (signal: ${result}).` }] };
	},
});

export const MeetingExtension = defineExtension({ name: "meeting", tools: [startMeeting, endMeeting], tasks: [MeetingTimer] });

// ---------- 4. Chạy thử ----------
function textOf(message: unknown): string {
	const m = message as { role?: string; content?: unknown } | undefined;
	if (m?.role !== "assistant" || !Array.isArray(m.content)) return "";
	return m.content.map((c: { type: string; text?: string }) => (c.type === "text" ? c.text : "")).join("");
}

if (import.meta.main) {
	const registry = createRegistry();
	registry.install(MeetingExtension);
	const harness = await Harness.open(new MemoryStorage(), { models, registry }, context);
	const rl = createInterface({ input: process.stdin, output: process.stdout });
	try {
		const root = await harness.root(context, {
			agent: { model: { provider: PROVIDER_ID, modelId: "cc/claude-sonnet-5-5" } },
		});

		// Chat với model trong terminal; gõ "exit" để thoát
		console.log('Chat với agent (thử: "Tôi bắt đầu họp nhóm", rồi "Họp xong rồi"). Gõ exit để thoát.');
		for await (const line of rl) {
			const content = line.trim();
			if (content === "exit") break;
			if (content === "") continue;
			const settled = await (await root.submit({ type: "input", content }, context)).wait(context);
			if (settled.status === "done" && settled.type === "input") {
				const answer = await root.commit((tx) => tx.entry(AssistantEntry, settled.answer), context);
				console.log("🤖", textOf(answer?.model?.[0]));
			} else console.error("Không có câu trả lời:", settled);
		}
		// Nếu thoát khi họp chưa kết thúc thì task vẫn đang ngủ trong storage, không chờ nữa.
	} finally {
		rl.close();
		await harness.close(context);
	}
}
