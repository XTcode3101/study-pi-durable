import { BACKGROUND_CONTEXT } from "@earendil-works/chord/context";
import { AssistantEntry, createRegistry, Harness, MemoryStorage } from "@earendil-works/pi-durable";
import { models, PROVIDER_ID } from "./demo-provider-models.ts";
// context mang theo cơ chế hủy và telemetry, được truyền vào mọi lời gọi bất đồng bộ
const context = BACKGROUND_CONTEXT;

// Tạo harness để quản lý các conversation, từ storage, models và registry
const registry = createRegistry();
const harness = await Harness.open(new MemoryStorage(), { models, registry }, context);

try {
	// Tạo root (conversation mặc định) với agent dùng model đã chọn
	const root = await harness.root(context, {
		agent: {
			model: { provider: PROVIDER_ID, modelId: "cc/claude-sonnet-5-5" },
		},
	});

	// Gửi thử 1 submission, chờ và nhận kết quả
	const submission = await root.submit({ type: "input", content: "Thuận là ai" }, context);
	const settled = await submission.wait(context);
	if (settled.status === "done" && settled.type === "input") {
		const answer = await root.commit((tx) => tx.entry(AssistantEntry, settled.answer), context);
		console.log(answer?.model?.[0]);
	} else {
		console.error("Không có câu trả lời:", settled);
	}
} finally {
	await harness.close(context);
}
