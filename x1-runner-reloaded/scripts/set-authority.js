import fs from "node:fs";
import path from "node:path";
import { Connection, Keypair, PublicKey } from "@solana/web3.js";
import { setAuthority, AuthorityType, TOKEN_PROGRAM_ID } from "@solana/spl-token";

const PROGRAM_ID = process.env.PROGRAM_ID || "BtEdQBkQQMs1u1wFaMutrzVu54FyQrVWaRf2qpbxWqi4";

const configPath = path.join(process.cwd(), "config.json");
if (!fs.existsSync(configPath)) {
  console.error("Missing config.json.");
  process.exit(1);
}

const cfg = JSON.parse(fs.readFileSync(configPath, "utf8"));
const RPC = cfg.rpc || "https://rpc.testnet.x1.xyz";

const payerPath = process.env.SOLANA_WALLET || path.join(process.env.HOME, ".config/solana/x1-wallet.json");
const payer = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(payerPath, "utf8"))));

const connection = new Connection(RPC, "confirmed");
const programId = new PublicKey(PROGRAM_ID);
const agiMint = new PublicKey(cfg.agiMint);
const x1xMint = new PublicKey(cfg.x1xMint);

// Derive state PDA
const [statePda] = PublicKey.findProgramAddressSync(
  [Buffer.from("state"), agiMint.toBuffer(), x1xMint.toBuffer()],
  programId
);

console.log("Transferring X1X mint authority to state PDA...");
console.log("X1X Mint:", x1xMint.toBase58());
console.log("New Authority (State PDA):", statePda.toBase58());

try {
  await setAuthority(
    connection,
    payer,
    x1xMint,
    payer.publicKey,
    AuthorityType.MintTokens,
    statePda,
    [],
    { commitment: "confirmed" },
    TOKEN_PROGRAM_ID
  );
  console.log("\n✅ X1X mint authority transferred to state PDA");
} catch (err) {
  console.error("Error:", err.message);
  process.exit(1);
}
