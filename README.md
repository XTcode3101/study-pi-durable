# Pi Durable cơ bản qua 6 demo

Tutorial này dẫn bạn đi từ "gọi được một model" đến "agent có tool, hook, task chạy nền và signal đánh thức task", mỗi bước một file nhỏ chạy được.

> **Phạm vi:** đây chỉ là các tính năng cơ bản để bạn có thể bắt đầu xây ứng dụng với Pi durable, không phải toàn bộ ví dụ. Các phần như tích hợp MCP, plugin/package, subagent, rẽ nhánh ... chưa có ở đây, bạn có thể tìm hiểu thêm sau trong github chính thức https://github.com/earendil-works/pi/tree/main/packages/durable.

Phiên bản: `@earendil-works/pi-durable` `1.7.0`, `@earendil-works/pi-ai` `1.7.0`, `@earendil-works/chord` `1.7.0`.

## Mục lục

| Bước | File | Học được gì |
|---|---|---|
| 0 | [Chuẩn bị](#bước-0-chuẩn-bị) | Cài đặt, `.env`, Node |
| 1 | [demo-provider-models.ts](demo-provider-models.ts) | Cài provider và model |
| 2 | [demo-base-conversation.ts](demo-base-conversation.ts) | Chat thử với một Harness rỗng |
| 3 | [demo-tool.ts](demo-tool.ts) | Thêm tool qua extension |
| 4 | [demo-hook.ts](demo-hook.ts) | Hook chèn prompt trước mỗi request |
| 5 | [demo-task.ts](demo-task.ts) | Task chạy nền, tool tạo task |
| 6 | [demo-signal.ts](demo-signal.ts) | Signal đánh thức task đang ngủ |
| + | [demo-full-conversation.ts](demo-full-conversation.ts) | Ghép tất cả, chat nhiều lượt |

## Bức tranh chung

```
Harness ── điều phối, có scheduler chạy các task
  │
  ├─ Conversation (root)
  │     submit(input) → task "pi.generation" gọi model
  │                     model gọi tool → mỗi lời gọi là một task "pi.tool"
  │                     trả lời → ghi AssistantEntry → submission "done"
  │
  └─ Task của bạn: máy trạng thái có checkpoint
        pending → running → sleeping / waiting → running → terminal
```

Ba ý cần nhớ, bước nào cũng dùng lại:

1. **Mọi thứ là task có checkpoint.** Cả lượt gọi model lẫn lời gọi tool đều là task, nên chung một cơ chế lưu và chạy tiếp.
2. **Tạo và chạy tách nhau.** Bạn (host, tool hoặc hook) chỉ *tạo* task. Scheduler *chạy* nó.
3. **Extension là đơn vị đóng gói.** Tool, hook, task đều cài vào registry qua extension, Harness tìm theo tên.

Ở mọi lời gọi bất đồng bộ bạn sẽ thấy tham số `context`. Đó là `Context` của Chord, mang tín hiệu hủy và telemetry. Tutorial này luôn dùng `BACKGROUND_CONTEXT` (context gốc, không hủy).

---

## Bước 0: Chuẩn bị

**Yêu cầu:** Node.js 24 trở lên. Các demo chạy thẳng file `.ts` bằng `node` (Node tự bỏ kiểu), dùng `import.meta.main` và `process.loadEnvFile`. Tác giả chạy trên Node `v24.20.0`, Windows 10.

**Lưu ý:** `node file.ts` chỉ *bỏ* kiểu chứ không *kiểm tra* kiểu. Muốn kiểm tra kiểu, dùng editor hoặc `tsc`.

```powershell
cd demo\study-pi-durable
npm install
```

Tạo file `.env` **cùng thư mục bạn chạy lệnh** (Node đọc `.env` theo thư mục hiện tại, không theo vị trí file code):

```
CREWROUTE_BASE_URL=https://<host-cua-ban>/v1
CREWROUTE_API_KEY=<khoa-api-cua-ban>
```

Có sẵn mẫu trong `.env.example`. Đừng commit `.env`.

Mọi lệnh bên dưới chạy từ thư mục này:

```powershell
cd D:\Study-pi-durable\demo\study-pi-durable
```

---

## Bước 1: Provider và model

**File:** [demo-provider-models.ts](demo-provider-models.ts)

**Mục tiêu:** khai báo nơi gọi model (provider) và danh sách model, để các bước sau dùng chung.

Provider ở đây là một proxy tương thích giao thức OpenAI Completions. File làm 4 việc:

```ts
// 1. đọc biến môi trường (.env)
process.loadEnvFile(".env");

// 2. mô tả từng model
const crewrouteModels: Model<"openai-completions">[] = MODEL_DEFS.map((m) => ({
	...m,
	api: "openai-completions", // giao thức gọi API
	provider: PROVIDER_ID,
	baseUrl: BASE_URL,
	// ... reasoning, input, cost, contextWindow, maxTokens
}));

// 3. tạo provider; khóa API đọc từ biến môi trường, không ghi cứng trong code
const crewroute = createProvider({
	id: PROVIDER_ID,
	name: "CrewRoute",
	baseUrl: BASE_URL,
	auth: { apiKey: envApiKeyAuth("CrewRoute API key", ["CREWROUTE_API_KEY"]) },
	models: crewrouteModels,
	api: openAICompletionsApi(),
});

// 4. đăng ký provider vào đối tượng models, các file khác import `models`
export const models = createModels();
models.setProvider(crewroute);
```

Các file sau import `models` và `PROVIDER_ID` từ đây, rồi chọn model bằng `{ provider: PROVIDER_ID, modelId: "..." }`.

**Chạy thử:**

```powershell
node demo-provider-models.ts
```

Khối `if (import.meta.main)` ở cuối chỉ chạy khi bạn chạy thẳng file này (không chạy khi file khác import nó). Nó gọi `models.complete(...)` với câu "Trả lời đúng một chữ: pong" và in nội dung model trả về.

**Lỗi thường gặp:**

| Lỗi | Nguyên nhân |
|---|---|
| `Thiếu biến môi trường CREWROUTE_BASE_URL` | Không có `.env` ở thư mục đang chạy lệnh. Khối `try/catch` ở đầu file nuốt lỗi "không thấy file" nên bạn chỉ thấy lỗi này |
| `Request failed: ...` | Sai khóa, sai URL, hoặc dịch vụ proxy đang lỗi |

---

## Bước 2: Base conversation, chat với Harness rỗng

**File:** [demo-base-conversation.ts](demo-base-conversation.ts)

**Mục tiêu:** dựng Harness tối thiểu, gửi một câu, nhận câu trả lời.

```ts
const context = BACKGROUND_CONTEXT;

// registry rỗng: chưa có extension nào
const registry = createRegistry();
const harness = await Harness.open(new MemoryStorage(), { models, registry }, context);

try {
	// root là conversation mặc định; agent chọn model
	const root = await harness.root(context, {
		agent: { model: { provider: PROVIDER_ID, modelId: "cc/claude-sonnet-5-5" } },
	});

	// submit tiếp nhận input; wait chờ đến khi có kết quả
	const submission = await root.submit({ type: "input", content: "Thuận là ai" }, context);
	const settled = await submission.wait(context);

	if (settled.status === "done" && settled.type === "input") {
		// settled.answer là id của entry câu trả lời; đọc entry đó ra
		const answer = await root.commit((tx) => tx.entry(AssistantEntry, settled.answer), context);
		console.log(answer?.model?.[0]);
	} else {
		console.error("Không có câu trả lời:", settled);
	}
} finally {
	await harness.close(context);
}
```

**Các khái niệm:**

- **Harness** quản lý các conversation, storage, models và registry. `MemoryStorage` lưu trong bộ nhớ (mất khi thoát process). Có storage bền (SQLite, JSONL) nhưng tutorial này chưa dùng.
- **Submission:** `submit()` tiếp nhận input và trả về một `Submission`. `wait()` trả về khi nó `done` (có câu trả lời) hoặc `unanswered` (lỗi, kèm `reason`). Khi model lỗi, bạn nhận `unanswered` với `reason: "model_error"` chứ không bị ném ngoại lệ.
- **Entry:** câu trả lời được lưu thành một entry kiểu `pi.assistant`. Lệnh `tx.entry(AssistantEntry, id)` *đọc lại* entry đó, vì generation task đã tự ghi nó trước khi submission `done`. `commit` chỉ bọc việc đọc trong một giao dịch nhất quán.
- **Vì sao `model?.[0]`:** một entry có nhiều trường (`id`, `kind`, `model`, `data`...). `model` là mảng message gửi cho model. Với `pi.assistant`, mảng này có đúng một phần tử, là `AssistantMessage` (có `role`, `content`, `usage`...). `[0]` lấy phần tử đó.
- **`role` của `model[0]` không luôn là `assistant`.** Với entry khác (ví dụ tóm tắt compaction) nó có thể là `user`. Nếu đọc entry bất kỳ, hãy kiểm `kind` hoặc `role` trước.

Muốn in riêng phần chữ:

```ts
const msg = answer?.model?.[0];
if (msg?.role === "assistant") {
	console.log(msg.content.map((c) => (c.type === "text" ? c.text : "")).join(""));
}
```

**Chạy thử:** `node demo-base-conversation.ts`

> **Ghi chú: muốn tiếp tục sau khi tắt process thì sao?**
> Chỉ cần **dựng lại Harness** rồi gọi **`harness.resume()`**. Không cần tạo lại gì khác:
>
> ```ts
> import { openNodeSqliteStorage } from "@earendil-works/pi-durable/storage/sqlite/node";
>
> // cùng storage, models, registry như lần trước
> const harness = await Harness.open(await openNodeSqliteStorage("./session.sqlite"), { models, registry }, context);
> const root = await harness.root(context); // vẫn là root của lần trước
> harness.resume();                          // chạy tiếp mọi việc lần trước bỏ dở
> ```
>
> - **Điều kiện bắt buộc là storage bền** (SQLite hoặc JSONL). Demo này dùng `MemoryStorage` nên tắt process là mất hết, không có gì để tiếp tục.
> - **Phải cài lại đúng các extension** vào `registry` như lần trước. Conversation chỉ lưu *tên* extension, còn code của tool, hook, task nằm ở process của bạn. Thiếu extension thì việc liên quan bị chặn.
> - **`resume()` bật scheduler.** Việc bị ngắt do crash hoặc đóng Harness vẫn ở trạng thái chờ cho đến khi scheduler chạy. `submit()` hoặc `wait()` cũng tự bật scheduler, nhưng `resume()` là cách để *tiếp tục việc dở mà không gửi gì mới*.
> - Nguồn: README của `@earendil-works/pi-durable`, mục [Persist and Resume](../../pi-source/packages/durable/README.md#persist-and-resume). Tutorial này **chưa chạy thử** việc này; xem bảng "Điều chưa kiểm chứng" ở cuối.

---

## Bước 3: Tool

**File:** [demo-tool.ts](demo-tool.ts)

**Mục tiêu:** cho model một tool để gọi.

```ts
export const getThuanInformation = defineTool({
	name: "get-thuan-information",
	description: "Lấy thông tin về Thuận (nghề nghiệp, nơi làm việc)",
	parameters: obj({}),   // schema tham số (pi-schema); tool này không có tham số
	replay: "safe",
	execute: async () => ({
		output: [{ type: "text", text: "Thuận là thực tập sinh tại Bkav." }],
	}),
});

// Tool phải nằm trong extension thì mới nạp được vào Harness
const ThuanExtension = defineExtension({ name: "thuan", tools: [getThuanInformation] });

const registry = createRegistry();
registry.install(ThuanExtension);
```

**Ý chính:**

- **Tool không tự đăng ký.** Tool phải nằm trong `defineExtension({ tools: [...] })`, rồi `registry.install(...)`. Mặc định mọi conversation dùng *hết* extension đã cài, nên ở `harness.root` bạn không cần khai báo gì thêm.
- **`agent.tools: [...]` chỉ để lọc**, không phải để thêm. Nó chọn theo *tên* trong số tool của các extension đã chọn; tên không có thì bị bỏ qua âm thầm. Vì vậy `demo-tool.ts` khai báo tool ở extension *và* lọc ở `agent`; nếu chỉ lọc mà quên cài extension thì model không có tool.
- **`replay: "safe"`:** mỗi lời gọi tool chạy thành một task riêng, và intent được commit *trước* khi `execute()` chạy. Nếu process chết giữa lúc gọi, tool chỉ được chạy lại khi khai `replay: "safe"`; nếu không, model nhận kết quả lỗi `interrupted`. Chỉ khai `safe` cho tool chạy lại không gây hại (không có tác động ra ngoài, hoặc đã chống trùng).
- **Kết quả tool** có ba kênh: `output` (cho model), `structuredOutput` (cho chương trình gọi tool), `details` (cho UI).
- **Model có thể không gọi tool.** Câu "Thuận là ai" không ép gọi tool. Muốn chắc, hãy nói rõ: "Hãy dùng tool get-thuan-information để cho biết Thuận là ai."

**Chạy thử:** `node demo-tool.ts`

---

## Bước 4: Hook

**File:** [demo-hook.ts](demo-hook.ts)

**Mục tiêu:** chèn thêm prompt vào *mỗi request* gửi lên model, mà không đụng vào câu người dùng gõ.

```ts
const InjectPrompt = hook(GenerationTask, {
	beforeRequest: ({ messages }) => ({
		messages: [
			{ role: "user", content: "Thuận vào công ty năm 2025.", timestamp: Date.now() },
			...messages,
		],
	}),
});

export const PromptExtension = defineExtension({ name: "prompt-hook", hooks: [InjectPrompt] });
```

**Ý chính:**

- **`hook(GenerationTask, { beforeRequest })`** chạy trước mỗi lần gửi request lên model (kể cả retry). Nó nhận `{ messages }` và trả `{ messages }` mới để thay.
- **`...messages` là spread:** trải từng phần tử của mảng cũ vào mảng mới. Thiếu dấu `...` thì bạn được mảng lồng mảng, sai kiểu. Muốn chèn vào cuối thay vì đầu thì đổi thứ tự: `[...messages, prompt]`.
- **Kết quả chỉ dùng cho request đó**, không lưu vào transcript.
- **Hook cũng phải nằm trong extension** (`hooks: [...]`) rồi `install`.
- Ngoài `beforeRequest`, `GenerationTask` còn các hook `beforeProviderRequest`, `afterResponse`, `onYield`, `afterTools`, `afterRun`; còn tool có `beforeTool`, `afterTool`.

**Cách kiểm chứng hook có tác dụng:** demo hỏi "Thuận vào công ty năm nào?". Câu này không chứa năm nào, nên model chỉ trả lời được nhờ prompt do hook chèn. Khi chạy thật, model trả "Thuận vào công ty năm **2025**."

**Chạy thử:** `node demo-hook.ts`

---

## Bước 5: Task

**File:** [demo-task.ts](demo-task.ts)

**Mục tiêu:** viết một việc chạy nền, ngủ được, sống sót qua restart. Ví dụ: nhắc việc sau N giây.

### 5.1 Định nghĩa task

```ts
export const Reminder = defineTask<{ text: string; at: number }, { phase: "wait" } | { phase: "deliver" }, null>({
	name: "app.reminder",
	version: 1,
	initial: () => ({ phase: "wait" }),
	phases: {
		// pha "wait": lưu lệnh ngủ rồi kết thúc pha
		wait: (task, runtime, taskContext) => runtime.sleepUntil(task.input.at, { phase: "deliver" }, taskContext),
		// pha "deliver": làm việc thật, rồi commit kết quả cuối
		deliver: async (task, runtime, taskContext) => {
			await notify(task.input.text);
			await runtime.commit(() => ({ status: "terminal", outcome: { status: "completed", result: null } }), taskContext);
		},
	},
	abort: (_task, runtime, taskContext) =>
		runtime.commit(() => ({ status: "terminal", outcome: { status: "aborted" } }), taskContext),
});
```

**Ba kiểu generic `I`, `S`, `R`:**

| Generic | Nghĩa | Ở đây |
|---|---|---|
| `I` | Input cố định, truyền lúc tạo task (`task.input`) | `{ text, at }` |
| `S` | Checkpoint, trạng thái được lưu. Bắt buộc có `phase: string` | `wait` hoặc `deliver` |
| `R` | Kiểu kết quả cuối | `null` |

**Năm trường bắt buộc:** `name`, `version`, `initial`, `phases`, `abort`.

- `name` là tên loại task trong storage; `version` để Harness biết khi bản ghi cũ không khớp code mới (tùy chọn `migrate` để chuyển dữ liệu cũ).
- `phases` phải có handler cho *mọi* `phase` trong `S`. Thiếu một pha thì TypeScript báo lỗi. (Chỉ khi bạn chạy kiểm tra kiểu; `node` thì bỏ qua kiểu.)
- Mỗi handler **bắt buộc** đưa task đi tiếp bằng `runtime.commit(...)` hoặc `runtime.sleepUntil(...)`. Trả về mà không có tiến triển bền sẽ làm task bị đánh dấu lỗi.
- `abort` chạy khi task bị hủy và phải commit trạng thái `terminal`.

### 5.2 Phase và status khác nhau

| | `phase` | `status` |
|---|---|---|
| Ai đặt tên | Bạn | Thư viện |
| Nằm ở | Checkpoint (`S`) | Kết quả của `runtime.commit()` |
| Trả lời câu hỏi | "Lần tới chạy handler nào?" | "Task đang ở trạng thái vòng đời nào?" |
| Giá trị | tùy bạn (`wait`, `deliver`...) | `pending`, `running`, `sleeping`, `waiting`, `terminal` |

Vòng đời với `Reminder`:

```
createTask         → pending   (checkpoint: wait)
scheduler nhận     → running   → handler "wait" chạy → sleepUntil
đang ngủ           → sleeping  (checkpoint đã là "deliver")
đến giờ            → running   → handler "deliver" chạy
commit terminal    → terminal
```

Chú ý: checkpoint `deliver` được lưu **ngay lúc `wait` đi ngủ**, không phải lúc đến giờ. Checkpoint là "bước kế tiếp sẽ làm".

Phần **bạn viết** chỉ là các bước đi *ra khỏi* `running`. Bước đi *vào* `running` luôn do scheduler làm, trước khi gọi handler của bạn.

### 5.3 Tạo task và để nó chạy

Tạo và chạy là hai việc khác nhau:

| Việc | Ai làm | Cách |
|---|---|---|
| Tạo task | Host, tool hoặc hook | `tx.createTask(Reminder, input, { ownership })` |
| Chạy task | Scheduler | Tự chạy khi có `resume()`, `submit()` hoặc `waitForTask()` |

Trong `demo-task.ts`, **tool tạo task** (model gọi tool này khi người dùng nhờ nhắc việc):

```ts
export const setReminder = defineTool({
	name: "set_reminder",
	description: "Đặt nhắc việc: sau `seconds` giây sẽ nhắc nội dung `text`. ...",
	parameters: obj({ text: str(), seconds: num() }),
	execute: async (args, api, toolContext) => {
		// trong tool, ghi bằng api.commit (không có biến harness ở đây)
		const taskId = await api.commit(
			(tx) =>
				tx.createTask(
					Reminder,
					{ text: args.text, at: Date.now() + args.seconds * 1000 },
					{ ownership: { kind: "conversation" }, background: true },
				),
			toolContext,
		);
		return { output: [{ type: "text", text: `Đã đặt nhắc "${args.text}" sau ${args.seconds} giây.` }] };
	},
});

// một extension mang cả tool lẫn task
export const ReminderExtension = defineExtension({ name: "reminder", tools: [setReminder], tasks: [Reminder] });
```

- **`ownership: { kind: "conversation" }`:** task thuộc về conversation. Task cũng có thể thuộc một task khác (task con).
- **`background: true`:** task không giữ conversation bận và không bị hủy khi lượt chat bị hủy. Nhờ vậy model trả lời ngay sau khi đặt nhắc, còn task tiếp tục chạy nền.
- **Tool không khai `replay: "safe"`** vì nó tạo task: nếu chạy lại sau crash, nó sẽ tạo trùng. Để dùng `safe` đúng, cần cách tìm lại task đã tạo.
- **`sleepUntil` không giữ process.** Trong lúc ngủ không có code nào chạy. Sau khi restart, task ngủ tiếp đến giờ.
- **Pha chạy lại từ đầu sau restart.** Nếu process chết giữa `notify(...)` và commit trong `deliver`, `notify` có thể chạy hai lần. Với tác động ra ngoài (gửi mail), phải chống trùng (idempotent).

**Chạy thử:** `node demo-task.ts` (gọi model). Demo gửi câu "Hãy đặt nhắc tôi Họp nhóm sau 3 giây." rồi chờ 5 giây. Bạn sẽ thấy tool tạo task, model trả lời, và sau ~3 giây dòng `🔔 Nhắc: ...` in ra từ task nền.

---

## Bước 6: Signal

**File:** [demo-signal.ts](demo-signal.ts)

**Mục tiêu:** đánh thức một task đang ngủ bằng sự kiện bên ngoài, loại sự kiện không biết trước thời điểm (một người trả lời, một webhook).

`Reminder` ngủ đến *giờ cố định*. Signal cho task ngủ *cho đến khi có người gửi tín hiệu*, mà vẫn không giữ process.

**Kịch bản demo:** chat "Tôi bắt đầu họp nhóm" thì tool tạo task bấm giờ; chat "Họp xong" thì tool gửi signal; task dậy và in tổng thời gian họp.

### 6.1 Ba mảnh

```ts
// 1. Loại tín hiệu: có tên, version, schema của giá trị mang theo
export const MeetingEnded = defineSignal({ name: "app.meeting-ended", version: 1, schema: obj({}) });

// 2. Task ngủ chờ tín hiệu
type MeetingState = { phase: "start" } | { phase: "finished"; startedAt: number };
export const MeetingTimer = defineTask<{ title: string }, MeetingState, { durationMs: number } | null>({
	name: "app.meeting-timer",
	version: 1,
	initial: () => ({ phase: "start" }),
	phases: {
		start: (task, runtime, taskContext) => {
			const startedAt = runtime.now();
			return runtime.commit(
				() => ({
					status: "sleeping",
					signals: [MeetingEnded.key("end")],   // dậy khi khóa "end" có giá trị
					until: runtime.now() + DAY,           // hoặc sau 1 ngày, cái nào đến trước
					checkpoint: { phase: "finished", startedAt },
				}),
				taskContext,
			);
		},
		finished: async (task, runtime, taskContext) => {
			const state = await runtime.readSignal(MeetingEnded, "end", taskContext);
			if (state?.kind !== "value") {           // hết hạn, không có tín hiệu thật
				await runtime.commit(() => ({ status: "terminal", outcome: { status: "completed", result: null } }), taskContext);
				return;
			}
			const durationMs = runtime.now() - task.state.checkpoint.startedAt;
			console.log(`⏹️  Họp "${task.input.title}" kết thúc. Tổng thời gian: ...`);
			await runtime.commit(() => ({ status: "terminal", outcome: { status: "completed", result: { durationMs } } }), taskContext);
		},
	},
	abort: (_task, runtime, taskContext) =>
		runtime.commit(() => ({ status: "terminal", outcome: { status: "aborted" } }), taskContext),
});

// 3. Tool gửi tín hiệu (trong tool dùng tx.signal bên trong api.commit)
const result = await api.commit((tx) => tx.signal(taskId, MeetingEnded, "end", {}), toolContext);
```

Giờ bắt đầu `startedAt` nằm **trong checkpoint**, không phải biến bộ nhớ, nên về nguyên tắc nó sống qua restart.

### 6.2 Signal được nhận diện thế nào

Một signal được xác định bởi **cặp (loại, khóa)**:

```ts
tx.signal(taskId, MeetingEnded, "end", {})
//        ^task   ^loại        ^khóa ^giá trị
```

- **`MeetingEnded` (loại)** cho: một nửa định danh (cùng tên + cùng khóa mới khớp), kiểm tra giá trị theo schema (sai thì `invalid`), và gắn kiểu TypeScript cho giá trị.
- **`"end"` (khóa)** phải khớp với `MeetingEnded.key("end")` mà task ngủ chờ.
- **`taskId` phải do bên gửi giữ.** Hàm `createTask` trả về id; thư viện không tự đưa nó cho ai. Demo lưu vào một biến `meetingTaskId`. Ứng dụng thật phải lưu vào DB.

Kết quả gửi: `delivered`, `duplicate` (khóa đã có giá trị), `invalid` (sai schema), `closed` (task đã xong hoặc hết hạn), `not_found`.

### 6.3 Signal có đổi `sleeping` thành `running` không

Hiệu quả thì có, nhưng cơ chế gồm hai bước:

| Bước | Ai làm | Việc | `status` |
|---|---|---|---|
| 1 | `tx.signal` | Chỉ ghi giá trị vào `memos` của task | vẫn `sleeping` |
| 2 | Scheduler | Thấy khóa đã có giá trị, đặt `running` và gọi handler | `running` |

Signal giống bỏ thư vào hộp thư; scheduler là người đi kiểm hộp thư và đánh thức người đang ngủ.

Hai điều README ghi thêm: signal đến *sớm* (trước khi task kịp ngủ) vẫn được giữ và task dậy ngay; và không ai kiểm tra người gửi signal, nên host phải tự xác thực.

### 6.4 Nhánh hết hạn

Nếu quên báo họp xong, task vẫn dậy sau `until` (1 ngày) mà không có tín hiệu. Điều kiện `state?.kind !== "value"` bao cả hai trường hợp `expired` và `undefined`, để task kết thúc gọn thay vì tính nhầm "họp 24 giờ".

**Chạy thử:** `node demo-signal.ts`, rồi gõ lần lượt `Tôi bắt đầu họp nhóm`, chờ một lúc, `Họp xong rồi`, `exit`.

---

## Ghép tất cả: demo-full-conversation.ts

[demo-full-conversation.ts](demo-full-conversation.ts) nạp cả bốn extension (`thuan`, `reminder`, `meeting`, `prompt-hook`) vào một registry và có vòng lặp `while` để chat nhiều lượt:

```ts
const registry = createRegistry();
for (const extension of [ThuanExtension, ReminderExtension, MeetingExtension, PromptExtension]) registry.install(extension);

while (!closed) {
	const line = await rl.question("Bạn> ").catch(() => undefined);
	// ... submit, wait, in câu trả lời
}
```

```powershell
node demo-full-conversation.ts
```

Các câu để thử: "Thuận là ai?" (tool), "Thuận vào công ty năm nào?" (hook), "Nhắc tôi uống nước sau 5 giây" (tool + task), "Tôi bắt đầu họp nhóm" rồi "Họp xong" (tool + task + signal).

---

## Bảng tra nhanh

| Muốn | Dùng |
|---|---|
| Gọi model | `models.complete(model, { messages })` |
| Dựng hệ thống | `Harness.open(storage, { models, registry }, context)` |
| Gửi một câu và chờ | `root.submit({ type: "input", content }, context)` rồi `.wait(context)` |
| Thêm tool | `defineTool` → `defineExtension({ tools })` → `registry.install` |
| Sửa request trước khi gửi | `hook(GenerationTask, { beforeRequest })` trong extension |
| Việc chạy nền, ngủ được | `defineTask` → `defineExtension({ tasks })`, tạo bằng `tx.createTask` |
| Ngủ đến giờ | `runtime.sleepUntil(giờ, checkpointKế, ctx)` |
| Ngủ chờ sự kiện | `runtime.commit({ status: "sleeping", signals, until, checkpoint })` |
| Gửi sự kiện từ host | `harness.signal(taskId, token, key, value, ctx)` |
| Gửi sự kiện từ tool | `api.commit((tx) => tx.signal(taskId, token, key, value), ctx)` |
| Chờ task xong (host) | `harness.waitForTask(taskId, ctx)` |
| Dừng cả conversation | `root.abort(ctx)` |

## Lỗi thường gặp

| Hiện tượng | Nguyên nhân và cách xử lý |
|---|---|
| `Thiếu biến môi trường CREWROUTE_BASE_URL` | Chạy lệnh ở thư mục không có `.env`. `cd` vào đúng thư mục |
| `Không có câu trả lời: ... model_error` | Lỗi phía dịch vụ model (ví dụ `530 ... Cloudflare Tunnel error`). Không phải lỗi code; chờ và thử lại |
| Model không gọi tool | Câu hỏi chưa đủ rõ. Nói thẳng tên tool; kiểm tra tool nằm trong extension đã `install` |
| `tools: [x]` mà model không thấy tool | `tools` chỉ lọc theo tên trong extension đã chọn. Quên `defineExtension` + `install` thì tool bị bỏ qua âm thầm |
| Task tạo xong mà không chạy | Scheduler chưa chạy. Cần `resume()`, `submit()` hoặc `waitForTask()` |
| Dòng nhắc in sau khi chương trình đã thoát | Task nền cần process còn sống. Demo chờ 5 giây ở cuối để thấy nó |
| `ERR_USE_AFTER_CLOSE` khi pipe stdin | `readline` đã đóng vì stdin hết dữ liệu. Chạy tương tác trong terminal |
| Pipe nhiều dòng mà mất dòng | `rl.question` chỉ nhận dòng đến sau khi nó được gọi. Gõ tay thay vì pipe |

## Điều chưa kiểm chứng

Trung thực về mức độ kiểm chứng của tutorial này (Node `v24.20.0`, Windows 10):

| Phần | Trạng thái |
|---|---|
| Hook (`demo-hook.ts`) | Đã chạy với model thật, model trả đúng "năm 2025" |
| Task nhắc việc (`demo-task.ts`) | Đã chạy với model thật: model gọi `set_reminder`, nhắc in đúng sau 3 giây |
| Task + signal (`demo-signal.ts`) | Phần task và signal đã chạy đúng khi host tự tạo task và gửi signal (tổng thời gian 2524 ms cho lần hẹn 2,5 giây). **Đường model gọi `start_meeting` và `end_meeting` chưa chạy**: lúc viết, dịch vụ model đang lỗi |
| `demo-full-conversation.ts` | Nạp được 4 extension và thoát sạch; **chưa thấy model gọi tool trong file này** vì cùng lỗi model |
| `demo-provider-models.ts`, `demo-base-conversation.ts`, `demo-tool.ts` | Tác giả tutorial chưa chạy lại sau lần chỉnh cuối |
| Sống sót qua restart | **Chưa thử.** Mọi demo dùng `MemoryStorage`. Muốn thử phải dùng SQLite hoặc JSONL |
| Nhánh signal hết hạn, signal đến trước khi ngủ, gửi trùng | **Chưa chạy**, chỉ dựa trên README |

## Học tiếp

Các chủ đề chưa có demo: storage bền và recovery sau restart, `requestId` và hàng đợi, theo dõi tiến độ (`watch`), abort, subagent và fork, compaction. Tất cả có trong README của `@earendil-works/pi-durable` và thư mục `test/examples` (ví dụ `12-recovery.ts`, `30-reload-and-restart.ts`, `38-signals.ts`).
