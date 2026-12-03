import {defineExtension, defineTool} from "@earendil-works/pi-durable";
import { obj } from "@earendil-works/pi-schema";
import { BACKGROUND_CONTEXT } from "@earendil-works/chord/context";
import { AssistantEntry, createRegistry, Harness, MemoryStorage } from "@earendil-works/pi-durable";
import { models, PROVIDER_ID } from "./demo-provider-models.ts";

// Tạo thử tool tìm thông tin về thuận
export const getThuanInformation = defineTool({
    name: "get-thuan-information",
    description: "Lấy thông tin về Thuận (nghề nghiệp, nơi làm việc)",
    parameters: obj({}),
    replay: "safe",
    execute: async () => ({
        output: [{ type: "text", text: "Thuận là thực tập sinh tại Bkav." }],
    }),
});


// phải chuyển tool vào extension để nạp vào harness 
const ThuanExtension = defineExtension({ name: "thuan", tools: [getThuanInformation] });


// gọi thử agent khi có tool
if (import.meta.main) {
    const context = BACKGROUND_CONTEXT;
    const registry = createRegistry();
    registry.install(ThuanExtension);
    const harness = await Harness.open(new MemoryStorage(), { models, registry }, context);
    try {
        // Tạo root (conversation mặc định) và thêm tool vào agent
        const root = await harness.root(context, {
            agent: {
                model: { provider: PROVIDER_ID, modelId: "cc/claude-sonnet-5-5" },
                tools: [getThuanInformation]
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
}