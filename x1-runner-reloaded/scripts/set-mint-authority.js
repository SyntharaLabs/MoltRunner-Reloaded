import fs from "node:fs";
import path from "node:path";
import { Connection, Keypair, PublicKey } from "@solana/web3.js";
import { setAuthority, AuthorityType, TOKEN_PROGRAM_ID } from "@solana/spl-token";

const PROGRAM_ID = process.env.PROGRAM_ID;
if (!PROGRAM_ID) {
  console.error("Set PROGRAM_ID env to your deployed program id.");
  process.exit(1);
}

const configPath = path.join(process.cwd(), "config.json");
if (!fs.existsSync(configPath)) {
  console.error("Missing config.json. Run npm run init-mints first.");
  process.exit(1);
}

const cfg = JSON.parse(fs.readFileSync(configPath, "utf8"));
const RPC = cfg.rpc || "https://rpc.testnet.x1.xyz";

const payerPath = process.env.SOLANA_WALLET || path.join(process.env.HOME, ".config/solana/id.json");
const payer = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(payerPath, "utf8"))));

const connection = new Connection(RPC, "confirmed");
const programId = new PublicKey(PROGRAM_ID);
const agiMint = new PublicKey(cfg.agiMint);
const x1xMint = new PublicKey(cfg.x1xMint);

const [statePda] = PublicKey.findProgramAddressSync(
  [Buffer.from("state"), agiMint.toBuffer(), x1xMint.toBuffer()],
  programId
);

console.log("Setting X1X mint authority to PDA:", statePda.toBase58());
await setAuthority(
  connection,
  payer,
  x1xMint,
  payer.publicKey,
  AuthorityType.MintTokens,
  statePda,
  [],
  TOKEN_PROGRAM_ID
);

console.log("Done.");
