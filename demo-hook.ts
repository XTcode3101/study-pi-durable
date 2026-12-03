import { BACKGROUND_CONTEXT } from "@earendil-works/chord/context";
import { AssistantEntry, createRegistry, defineExtension, GenerationTask, Harness, hook, MemoryStorage } from "@earendil-works/pi-durable";
import { models, PROVIDER_ID } from "./demo-provider-models.ts";


//hook thêm prompt vào trước requests
const InjectPrompt = hook(GenerationTask, {
	beforeRequest: ({ messages }) => ({
		messages: [
			{ role: "user", content: "Thuận vào công ty năm 2025.", timestamp: Date.now() },
			...messages,
		],
	}),
});

// hook phải nằm trong extension để nạp vào registry
export const PromptExtension = defineExtension({ name: "prompt-hook", hooks: [InjectPrompt] });

if (import.meta.main) {
	const context = BACKGROUND_CONTEXT;
	const registry = createRegistry();
	registry.install(PromptExtension);
	const harness = await Harness.open(new MemoryStorage(), { models, registry }, context);
	try {
		const root = await harness.root(context, {
			agent: { model: { provider: PROVIDER_ID, modelId: "cc/claude-sonnet-5-5" } },
		});

		// Câu hỏi không chứa thông tin năm: model chỉ trả lời được nhờ prompt do hook chèn
		const submission = await root.submit({ type: "input", content: "Thuận vào công ty năm nào?" }, context);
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
}
