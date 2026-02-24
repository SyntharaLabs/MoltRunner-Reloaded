import { Connection, PublicKey } from "@solana/web3.js";
import { getMint } from "@solana/spl-token";

const RPC = "https://rpc.mainnet.x1.xyz";
const AGI_MINT = "7SXmUpcBGSAwW5LmtzQVF9jHswZ7xzmdKqWa4nDgL3ER";

const connection = new Connection(RPC, "confirmed");

const mintKey = new PublicKey(AGI_MINT);
const info = await connection.getAccountInfo(mintKey);
if (!info) {
  console.error("AGI mint not found on mainnet");
  process.exit(1);
}

const tokenProgram = info.owner.toBase58();
const mint = await getMint(connection, mintKey, "confirmed", info.owner);

console.log(JSON.stringify({
  mint: AGI_MINT,
  tokenProgram,
  decimals: mint.decimals,
  supply: mint.supply.toString()
}, null, 2));
