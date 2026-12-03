import { BACKGROUND_CONTEXT } from "@earendil-works/chord/context";
import { num, obj, str } from "@earendil-works/pi-schema";
import { AssistantEntry, createRegistry, defineExtension, defineTask, defineTool, Harness, MemoryStorage } from "@earendil-works/pi-durable";
import { models, PROVIDER_ID } from "./demo-provider-models.ts";

const context = BACKGROUND_CONTEXT;

// Tác động ra bên ngoài. Ở đây chỉ in ra console; thực tế có thể là gửi mail/tin nhắn.
// Pha "deliver" có thể chạy lại nếu process chết trước khi commit, nên hàm này nên idempotent.
async function notify(text: string) {
	console.log(`[${new Date().toLocaleTimeString()}] 🔔 Nhắc: ${text}`);
}

// ---------- 1. Task ----------
// Task = máy trạng thái nhỏ. Ba kiểu generic: input cố định, checkpoint (trạng thái lưu), result.
// Checkpoint được lưu sau mỗi pha, nên sau khi restart task chạy tiếp từ pha đã lưu.
export const Reminder = defineTask<{ text: string; at: number }, { phase: "wait" } | { phase: "deliver" }, null>({
	name: "app.reminder", // tên định danh trong storage
	version: 1, // đổi hành vi thì tăng version
	initial: () => ({ phase: "wait" }), // checkpoint đầu tiên

	phases: {
		// Pha "wait": lưu lệnh ngủ rồi kết thúc pha. Trong lúc ngủ không có code nào chạy.
		wait: (task, runtime, taskContext) => runtime.sleepUntil(task.input.at, { phase: "deliver" }, taskContext),

		// Pha "deliver": làm việc thật, rồi commit kết quả cuối.
		deliver: async (task, runtime, taskContext) => {
			await notify(task.input.text);
			await runtime.commit(() => ({ status: "terminal", outcome: { status: "completed", result: null } }), taskContext);
		},
	},

	// Chạy thay cho các pha khi harness.abortTask() được gọi; quyết định kết quả cuối.
	abort: (_task, runtime, taskContext) =>
		runtime.commit(() => ({ status: "terminal", outcome: { status: "aborted" } }), taskContext),
});

// ---------- 2. Tool tạo task ----------
// Model gọi tool này khi người dùng nhờ nhắc việc. Tool chỉ TẠO task (ghi vào storage);
// việc chạy do scheduler lo, và sleep không giữ process.
const REMIND_PARAMS = obj({ text: str(), seconds: num() });
export const setReminder = defineTool({
	name: "set_reminder",
	description: "Đặt nhắc việc: sau `seconds` giây sẽ nhắc nội dung `text`. Dùng khi người dùng nhờ nhắc việc.",
	parameters: REMIND_PARAMS,
	execute: async (args, api, toolContext) => {
		// Tool chạy trong 1 task (pi.tool) riêng; api.commit ghi cùng task đó.
		// background: true → task nhắc việc không giữ conversation bận và sống sót khi cha bị abort.
		const taskId = await api.commit(
			(tx) =>
				tx.createTask(
					Reminder,
					{ text: args.text, at: Date.now() + args.seconds * 1000 },
					{ ownership: { kind: "conversation" }, background: true },
				),
			toolContext,
		);
		console.log(`[${new Date().toLocaleTimeString()}] Tool đã tạo task ${taskId}, nhắc sau ${args.seconds}s`);
		return { output: [{ type: "text", text: `Đã đặt nhắc "${args.text}" sau ${args.seconds} giây.` }] };
	},
});

// ---------- 3. Extension ----------
// Một extension mang cả tool lẫn task; Harness tìm code task theo tên trong registry.
export const ReminderExtension = defineExtension({ name: "reminder", tools: [setReminder], tasks: [Reminder] });

// ---------- 4. Chạy thử ----------
if (import.meta.main) {
	const registry = createRegistry();
	registry.install(ReminderExtension);
	const harness = await Harness.open(new MemoryStorage(), { models, registry }, context);
	try {
		const root = await harness.root(context, {
			agent: { model: { provider: PROVIDER_ID, modelId: "cc/claude-sonnet-5-5" } },
		});

		const submission = await root.submit(
			{ type: "input", content: "Hãy đặt nhắc tôi Họp nhóm sau 3 giây." },
			context,
		);
		const settled = await submission.wait(context);
		if (settled.status === "done" && settled.type === "input") {
			const answer = await root.commit((tx) => tx.entry(AssistantEntry, settled.answer), context);
			const reply = answer?.model?.[0];
			// model[] là Message[] chung (content có thể là string), nên thu hẹp theo role trước
			if (reply?.role === "assistant") {
				console.log("Model:", reply.content.map((c) => (c.type === "text" ? c.text : "")).join(""));
			}
		} else {
			console.error("Không có câu trả lời:", settled);
		}

		// Task nhắc việc là task nền nên submission xong không chờ nó; đợi thêm để thấy thông báo.
		await new Promise((resolve) => setTimeout(resolve, 5000));
	} finally {
		await harness.close(context);
	}
}
