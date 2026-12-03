import { createModels, createProvider, envApiKeyAuth, type Model } from "@earendil-works/pi-ai";
import { openAICompletionsApi } from "@earendil-works/pi-ai/api/openai-completions.lazy";


// Load biến môi trường
try {
	process.loadEnvFile(".env");
} catch {
	// không có .env thì dùng biến môi trường hiện có
}

// Khai báo id provider và đường dẫn gọi API
export const PROVIDER_ID = "crewroute";
const BASE_URL = process.env.CREWROUTE_BASE_URL;
if (!BASE_URL) throw new Error("Thiếu biến môi trường CREWROUTE_BASE_URL (vd: https://crewroute.aibachkhoa.com/v1)");


// Khai báo danh sách model
const MODEL_DEFS = [
	{ id: "openrouter/deepseek/deepseek-v4.1-flash", name: "DeepSeek V4.1 Flash (CrewRoute)" },
	{ id: "sonnet", name: "sonnet" },
	{ id: "opus", name: "opus" },
	{ id: "cc/claude-sonnet-5-5", name: "claude-sonnet-5-5" },
	{ id: "openrouter/z-ai/glm-5.3-flash", name: "glm-5.3-flash" },
	{ id: "fpt/DeepSeek-V4.1-Flash", name: "fpt/DeepSeek-V4.1-Flash" },
];
const crewrouteModels: Model<"openai-completions">[] = MODEL_DEFS.map((m) => ({
    ...m,
    api: "openai-completions", // giao thức gọi API
    provider: PROVIDER_ID,
    baseUrl: BASE_URL,
    reasoning: false,
    input: ["text"],
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    contextWindow: 50000,
    maxTokens: 100000,
}));


// Khai báo provider
const crewroute = createProvider({
    id: PROVIDER_ID,
    name: "CrewRoute",
    baseUrl: BASE_URL,
    // Đọc key từ biến môi trường, đừng hard-code vào mã nguồn
    auth: { apiKey: envApiKeyAuth("CrewRoute API key", ["CREWROUTE_API_KEY"]) },
    models: crewrouteModels,
    api: openAICompletionsApi(),
});


// Khai báo đối tượng models để quản lí các models và gọi đến chúng
export const models = createModels();
models.setProvider(crewroute);


// Test gọi thử đến model (chỉ chạy khi chạy trực tiếp file này)
if (import.meta.main) {
	const model = models.getModel(PROVIDER_ID, "cc/claude-sonnet-5-5");
	if (!model) throw new Error("Không tìm thấy model cc/claude-sonnet-5-5 trong provider crewroute");
	const res = await models.complete(model, {
		messages: [{ role: "user", content: "Trả lời đúng một chữ: pong", timestamp: Date.now() }],
	});
	if (res.stopReason === "error" || res.stopReason === "aborted") {
		console.error("Request failed:", res.errorMessage);
	} else {
		console.log(res.content);
	}
}
