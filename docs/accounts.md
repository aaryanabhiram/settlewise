# Accounts and access

Groups belong to people. This note describes how a person gets an account, how the server knows who is asking, who may see what, and what is *not* protected. The endpoints themselves are in [http-api.md](http-api.md).

## The model

- A **user** has an email address (their identity, unique, stored in lower case), a display name and a password.
- A **group** records the user who created it (`createdBy`). Its **members** are what expenses and payments refer to. A member is either **linked to a user** (`userId` is that user's id) or **only a name** (`userId` is `null`): a friend who does not use the application. Both can pay and share expenses; only linked members can open the group.
- **Being a member means** having a linked member in the group. The creator is the first member. Further people are added by a member, by name or by email address; adding by email links the group to that person's account, and it then appears in their list.
- **Everything about a group is for its members only**: the group, its balances and suggested payments, its expenses (with their history) and its settlements. A person who is not a member gets "not found", exactly as if the thing did not exist, so the answers do not reveal which groups exist.
- **Leaving.** A member can leave a group when they are settled up; they then stay in the member list marked as having left, can still read the group, and cannot change it. The group's creator is its **leader**: the leader can remove members, bring them back and delete the group. A member who left can take the group off their own list, after which it answers "not found" to them as to a stranger. The rules are in [group-lifecycle.md](group-lifecycle.md).

## Passwords

A password is never stored. What is stored is the output of **scrypt** (a deliberately slow, memory-hungry function from Node.js's built-in `crypto` module) with a random 16-byte salt, written as `scrypt$16$salt$hash`. The 16 is the cost: the work is 2^16 steps (about 64 MiB of memory and, on a modern computer, on the order of 0.1 seconds per password), which makes guessing passwords against a stolen database expensive. Node runs at most four of these at a time, so a flood of logins cannot use more than about 256 MiB. (Current guidance for scrypt asks for a little more, 2^17, where memory allows; the cost can be raised by changing one constant, and passwords made at the old cost still verify.) The cost is stored with each hash, so it can be raised later and older passwords still verify. Comparing a password with the stored hash is done in constant time. A password needs at least 10 characters and at most 256 bytes (so a huge password cannot be used to make the server do huge work); any characters and spaces are allowed.

No library is used for any of this.

## Sessions

Logging in (or registering) creates a **session**: a random 256-bit token, given to the browser in a cookie called `sid`. The database keeps only the **SHA-256 hash** of the token, so a copy of the database cannot be used to log in as anybody. Every login creates a new token (a token chosen by the client is never used). A session lasts 30 days; MongoDB deletes expired sessions by itself and the server also refuses an expired one that is not deleted yet. Logging out deletes the session on the server, so even a copied cookie stops working.

The cookie is:

| Setting | Why |
|---|---|
| `HttpOnly` | page scripts cannot read it, so a script injected into a page cannot steal the session |
| `SameSite=Lax` | the browser does not send it with requests that other websites cause |
| `Path=/` | it applies to the whole site |
| `Max-Age` 30 days | the same as the session |
| `Secure` (when `COOKIE_SECURE=true`) | the browser never sends it over plain HTTP; switch it on whenever the application is served over HTTPS |

## Forged requests

Because a browser attaches the cookie to every request, a page on another website could try to make the browser send a request to this server. Two independent checks stop that: `SameSite=Lax` (above), and a check of the `Origin` header on every request that changes something: if it names a different host than the one the request was sent to, the answer is `403`. The server also never sends CORS headers, so other websites cannot read its answers.

## Guessing passwords

- A failed login always gets the same answer ("email or password is incorrect"), whether or not the address has an account, and takes about the same time: when the address is unknown, the password is checked against a stored value that belongs to nobody, so the time does not give the answer away.
- After 8 failed attempts within 15 minutes for the same address from the same network address, further attempts are refused with `429` (even with the right password) until the oldest of those failures is 15 minutes old. A correct login clears the count.
- Behind a proxy the "network address" comes from the forwarding header, counted from the end by the number of proxies that `TRUST_PROXY` states, so an address that a caller writes into the header themselves is not believed (see [deployment.md](deployment.md)). Without a proxy the header is ignored altogether.
- Counting by address *and* network address means a stranger cannot lock somebody out of their own account from elsewhere, and one person cannot lock out everybody behind the same router.

## What is not protected, or not done

- **Email addresses are not verified.** Nothing is sent to them, so anybody can register an address that is not theirs. (The only thing an address is used for is to log in and to be found when somebody adds a person by email.)
- **No password reset or change, and no way to delete an account.** A forgotten password cannot be recovered.
- **The login limit is kept in the server's memory**: it is forgotten when the server restarts and would not be shared between several servers. Registering is not rate limited.
- **Finding people by email:** a logged-in member who adds somebody by email learns whether that address has an account.
- **No HTTPS is provided by the server itself.** Passwords and the cookie travel in clear text unless a deployment puts HTTPS in front and sets `COOKIE_SECURE=true`, which also makes the server send `Strict-Transport-Security` ([deployment.md](deployment.md)).
- **Only two roles:** the leader and ordinary members. Every member who is still in a group can add people, expenses and payments, and edit or void them. Leadership cannot be handed over and the leader cannot leave.
- **Groups created before accounts existed** (in a database made by an older version) have no members linked to accounts, so nobody can open them. There is no migration.
- **Check then act:** a request first checks that the caller is a member and then does its work as separate steps, so a request that arrives while the caller is being removed from the group may still be served once. The changes to a member themselves (leaving, being removed, coming back) are single atomic updates; the rule that a member must be settled up to leave is a check made just before, not a lock (see [group-lifecycle.md](group-lifecycle.md)).
- The reading of a member's identity is trusted to the cookie alone; there is no second factor and no list of a user's active sessions.
