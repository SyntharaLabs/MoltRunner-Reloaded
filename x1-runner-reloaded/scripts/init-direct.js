import fs from "node:fs";
import path from "node:path";
import { 
  Connection, 
  Keypair, 
  PublicKey, 
  Transaction, 
  TransactionInstruction,
  SystemProgram 
} from "@solana/web3.js";

const PROGRAM_ID = process.env.PROGRAM_ID || "BtEdQBkQQMs1u1wFaMutrzVu54FyQrVWaRf2qpbxWqi4";

const configPath = path.join(process.cwd(), "config.json");
if (!fs.existsSync(configPath)) {
  console.error("Missing config.json. Run npm run init-mints first.");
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
const [statePda, stateBump] = PublicKey.findProgramAddressSync(
  [Buffer.from("state"), agiMint.toBuffer(), x1xMint.toBuffer()],
  programId
);

console.log("State PDA:", statePda.toBase58());
console.log("AGI Mint:", agiMint.toBase58());
console.log("X1X Mint:", x1xMint.toBase58());

// Build initialize instruction data
// Discriminator for "initialize" = sha256("global:initialize")[0..8]
async function buildInitializeData() {
  const preimage = new TextEncoder().encode("global:initialize");
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", preimage));
  const discriminator = hash.slice(0, 8);
  
  // Parameters (all u64):
  // burn_per_jump: 0.1 AGI = 100_000_000 (9 decimals)
  // mint_per_jump: 1 X1X = 1_000_000_000 (9 decimals)
  // max_supply: 18.4B X1X = 18_400_000_000 * 10^9
  // curve_start_burn: 100k AGI = 100_000 * 10^9
  // min_rate_scaled: 0.3 * 1_000_000 = 300_000
  
  const burnPerJump = BigInt(100_000_000); // 0.1 * 10^9
  const mintPerJump = BigInt(1_000_000_000); // 1 * 10^9
  const maxSupply = BigInt("18400000000000000000"); // 18.4B * 10^9
  const curveStartBurn = BigInt("100000000000000"); // 100k * 10^9
  const minRateScaled = BigInt(300_000);
  
  const data = new Uint8Array(8 + 8 * 5);
  data.set(discriminator, 0);
  
  function writeU64LE(buf, offset, value) {
    let n = BigInt(value);
    for (let i = 0; i < 8; i++) {
      buf[offset + i] = Number(n & 0xffn);
      n >>= 8n;
    }
  }
  
  writeU64LE(data, 8, burnPerJump);
  writeU64LE(data, 16, mintPerJump);
  writeU64LE(data, 24, maxSupply);
  writeU64LE(data, 32, curveStartBurn);
  writeU64LE(data, 40, minRateScaled);
  
  return data;
}

async function main() {
  console.log("\nInitializing game state...");
  
  const ixData = await buildInitializeData();
  
  const ix = new TransactionInstruction({
    programId,
    keys: [
      { pubkey: statePda, isSigner: false, isWritable: true },
      { pubkey: payer.publicKey, isSigner: true, isWritable: true },
      { pubkey: agiMint, isSigner: false, isWritable: false },
      { pubkey: x1xMint, isSigner: false, isWritable: true },
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
    ],
    data: Buffer.from(ixData),
  });
  
  const tx = new Transaction().add(ix);
  tx.feePayer = payer.publicKey;
  const { blockhash } = await connection.getLatestBlockhash();
  tx.recentBlockhash = blockhash;
  
  tx.sign(payer);
  
  try {
    const sig = await connection.sendRawTransaction(tx.serialize());
    console.log("Transaction sent:", sig);
    await connection.confirmTransaction(sig, "confirmed");
    console.log("\n✅ State initialized at:", statePda.toBase58());
  } catch (err) {
    if (err.message?.includes("already in use")) {
      console.log("State already initialized at:", statePda.toBase58());
    } else {
      throw err;
    }
  }
  
  console.log("\nUpdate frontend config.js with:");
  console.log(`  gameProgramId: "${PROGRAM_ID}",`);
  console.log(`  x1xMint: "${x1xMint.toBase58()}",`);
  console.log(`  agiMint: "${agiMint.toBase58()}",`);
  console.log(`  mode: "live",`);
}

main().catch(console.error);
