import { createInterface } from "node:readline/promises";
import { BACKGROUND_CONTEXT } from "@earendil-works/chord/context";
import { AssistantEntry, createRegistry, defineExtension, Harness, MemoryStorage } from "@earendil-works/pi-durable";
import { models, PROVIDER_ID } from "./demo-provider-models.ts";
import { PromptExtension } from "./demo-hook.ts"; // hook: chèn prompt "Thuận vào công ty năm 2025" trước mỗi request
import { ReminderExtension } from "./demo-task.ts"; // tool set_reminder + task Reminder (nhắc việc sau N giây)
import { MeetingExtension } from "./demo-signal.ts"; // tool start_meeting/end_meeting + task MeetingTimer + signal
import { getThuanInformation } from "./demo-tool.ts"; // tool get-thuan-information

const context = BACKGROUND_CONTEXT;

// Tool của demo-tool.ts chưa có extension riêng, nên bọc ở đây
const ThuanExtension = defineExtension({ name: "thuan", tools: [getThuanInformation] });

// Lấy phần chữ của câu trả lời. model[0] là Message chung (content có thể là string) nên phải kiểm role trước.
function textOf(message: unknown): string {
	const m = message as { role?: string; content?: unknown } | undefined;
	if (m?.role !== "assistant" || !Array.isArray(m.content)) return "";
	return m.content.map((c: { type: string; text?: string }) => (c.type === "text" ? c.text : "")).join("");
}

// ---------- 1. Nạp tất cả extension (tool + task + hook) vào registry ----------
// Mặc định mỗi conversation dùng hết mọi extension đã cài, nên không cần khai báo thêm ở root.
const registry = createRegistry();
for (const extension of [ThuanExtension, ReminderExtension, MeetingExtension, PromptExtension]) registry.install(extension);

const harness = await Harness.open(new MemoryStorage(), { models, registry }, context);
const rl = createInterface({ input: process.stdin, output: process.stdout });
let closed = false;
rl.on("close", () => (closed = true)); // stdin đóng (Ctrl+D hoặc hết dữ liệu pipe) thì thoát vòng lặp

try {
	const root = await harness.root(context, {
		agent: { model: { provider: PROVIDER_ID, modelId: "cc/claude-sonnet-5-5" } },
	});

	console.log("Chat đa lượt. Thử:");
	console.log('  - "Thuận là ai?"                      → tool get-thuan-information');
	console.log('  - "Thuận vào công ty năm nào?"        → hook chèn prompt (không cần tool)');
	console.log('  - "Nhắc tôi uống nước sau 5 giây"     → tool set_reminder + task Reminder');
	console.log('  - "Tôi bắt đầu họp nhóm" … "Họp xong" → tool start_meeting/end_meeting + task + signal');
	console.log('Gõ "exit" để thoát.\n');

	// ---------- 2. Vòng lặp chat nhiều lần ----------
	while (!closed) {
		const line = await rl.question("Bạn> ").catch(() => undefined); // rl đóng giữa chừng thì question ném lỗi
		const content = line?.trim();
		if (content === undefined || content === "exit") break;
		if (content === "") continue;

		const submission = await root.submit({ type: "input", content }, context);
		const settled = await submission.wait(context);
		if (settled.status === "done" && settled.type === "input") {
			const answer = await root.commit((tx) => tx.entry(AssistantEntry, settled.answer), context);
			console.log("🤖", textOf(answer?.model?.[0]));
		} else {
			console.error("Không có câu trả lời:", settled.status === "unanswered" ? settled.reason : settled);
		}
	}
} finally {
	rl.close();
	// Task nền đang ngủ (nhắc việc, họp) sẽ mất cùng MemoryStorage khi thoát.
	await harness.close(context);
}
