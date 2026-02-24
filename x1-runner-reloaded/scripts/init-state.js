import fs from "node:fs";
import path from "node:path";
import { PublicKey } from "@solana/web3.js";
import * as anchor from "@coral-xyz/anchor";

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

const provider = anchor.AnchorProvider.env();
anchor.setProvider(provider);

const idlPath = path.join(process.cwd(), "target/idl/x1_runner.json");
if (!fs.existsSync(idlPath)) {
  console.error("Missing IDL. Run anchor build first.");
  process.exit(1);
}

const idl = JSON.parse(fs.readFileSync(idlPath, "utf8"));
const programId = new PublicKey(PROGRAM_ID);
const program = new anchor.Program(idl, programId, provider);

const agiMint = new PublicKey(cfg.agiMint);
const x1xMint = new PublicKey(cfg.x1xMint);

const [statePda] = PublicKey.findProgramAddressSync(
  [Buffer.from("state"), agiMint.toBuffer(), x1xMint.toBuffer()],
  programId
);

// Game parameters
const burnPerJump = Math.round(0.1 * Math.pow(10, cfg.agiDecimals));          // 0.1 AGI per jump
const mintPerJump = Math.round(1.0 * Math.pow(10, 9));                         // 1 X1X per jump
const maxSupply = (BigInt(18_400_000_000) * BigInt(10 ** 9)).toString();       // 18.4B X1X max
const curveStartBurn = (BigInt(100_000) * BigInt(10 ** cfg.agiDecimals)).toString(); // 100k AGI threshold
const minRateScaled = "300000";                                                 // 0.3 * 1e6 (30% floor)

console.log("Initializing game state with params:");
console.log({
  burnPerJump: `${burnPerJump} (0.1 AGI)`,
  mintPerJump: `${mintPerJump} (1 X1X)`,
  maxSupply: `${maxSupply} (18.4B X1X)`,
  curveStartBurn: `${curveStartBurn} (100k AGI)`,
  minRateScaled: `${minRateScaled} (0.3x floor)`,
});

try {
  await program.methods
    .initialize(
      new anchor.BN(burnPerJump),
      new anchor.BN(mintPerJump),
      new anchor.BN(maxSupply),
      new anchor.BN(curveStartBurn),
      new anchor.BN(minRateScaled)
    )
    .accounts({
      state: statePda,
      authority: provider.wallet.publicKey,
      agiMint,
      x1xMint,
      systemProgram: anchor.web3.SystemProgram.programId,
    })
    .rpc();

  console.log("\n✅ Initialized state PDA:", statePda.toBase58());
  console.log("\nNext steps:");
  console.log("1. Run set-mint-authority.js to transfer X1X mint authority to state PDA");
  console.log("2. Update config.js in the frontend with:");
  console.log(`   gameProgramId: "${PROGRAM_ID}",`);
  console.log(`   x1xMint: "${x1xMint.toBase58()}",`);
  console.log(`   agiMint: "${agiMint.toBase58()}",`);
} catch (err) {
  if (err.message?.includes("already in use")) {
    console.log("State already initialized at:", statePda.toBase58());
  } else {
    console.error("Failed to initialize:", err);
    process.exit(1);
  }
}
