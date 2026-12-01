# RAG-Xplorer

A workspace where a person uploads their own documents and chats with them, getting answers grounded in those documents with citations.

## Language

**Member**:
A person who signed up with email and password and keeps their workspace indefinitely.
_Avoid_: Registered user, account

**Guest**:
A visitor who started a private, temporary workspace with one click and no credentials. Nobody else can see a Guest's documents or chats, and the Workspace is gone for good once the Guest signs out or stays idle for a day. A Guest never becomes a Member.
_Avoid_: Anonymous user, demo user, trial user

**Workspace**:
Everything one Member or Guest owns: their documents, chat sessions and saved OpenAI key.
_Avoid_: Account, tenant

**Grounded Answer**:
An answer whose every claim comes from the Workspace's own documents, with a citation pointing at where.
_Avoid_: Response, generation

**Refusal**:
The answer given when the Workspace's documents don't cover the question: it says so instead of answering from general knowledge.
_Avoid_: Fallback, error

**Sample Document**:
The document every new Guest's Workspace starts with, so they can ask a question before uploading anything.
_Avoid_: Demo document, seed data
