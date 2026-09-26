# Backend (Express)

This API is deployable as an independent service.

## Local run

1. Install dependencies:
   - `npm install`
2. Create env file:
   - `cp .env.example .env`
3. Set required values:
   - `MONGODB_URI`
   - `JWT_SECRET`
   - `OPENAI_API_KEY`
   - `FRONTEND_URLS`
   - `AI_KNOWLEDGE_FILE`
   - `MUB_API_BASE_URL`
   - `MUB_API_EMAIL`
   - `MUB_API_PASSWORD`
4. Start:
   - `npm run dev`

## Required environment variables

- `PORT` - API port (default `5000`)
- `MONGODB_URI` - MongoDB connection string
- `JWT_SECRET` - JWT signing secret
- `OPENAI_API_KEY` - OpenAI API key
- `OPENAI_MODEL` - model name (default `gpt-4.1-mini`)
- `FRONTEND_URLS` - comma-separated allowed frontend origins for CORS
  - example: `https://your-frontend-domain.com,https://staging-frontend-domain.com`
- `AI_KNOWLEDGE_FILE` - text file used as the knowledge source for website replies
  - default: `src/knowledge/mubfilters.com.txt`
- `MUB_API_BASE_URL` - IFMS origin for employee lookups (default `https://mubfilters.cloud`)
- `MUB_API_EMAIL` - IFMS login email used by the backend
- `MUB_API_PASSWORD` - IFMS login password used by the backend

## AI knowledge gate behavior

- The model first understands the question, then may call a named tool. Node.js is the only layer that performs HTTP.
- Website questions (address, products, factory phone, delivery) are answered from `AI_KNOWLEDGE_FILE` with no tool call.
- Live tools and their HTTP paths:
  - `get_employee_summary` → `GET /api/employees/summary`
  - `search_employees` → `GET /api/employees` (name search; department/jabatan names are resolved in Node)
  - `get_payroll_summary` → `GET /api/payroll/summary`
  - `get_payroll_runs` → `GET /api/payroll/runs`
- The backend logs in with `POST /api/user/login`, caches the bearer token, and never lets the model invent a URL.
- Each HTTP call is logged as `[MUB API]` with method, URL, status, and duration. Tool names are logged too. Tokens and passwords are not logged.
- The login token stays on the server. It is not sent to the browser or to the model prompt.
- If a tool fails, or neither the tool result nor the knowledge file has the answer, the assistant returns a fallback message.
- Keep `src/knowledge/mubfilters.com.txt` aligned with your website content.

## Deploy independently

Deploy this folder (`backend`) as its own project/app.

- Start command: `npm run start`
- Health check: `GET /api/health`
- Node version: 18+ recommended
