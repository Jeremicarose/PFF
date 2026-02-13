#!/bin/bash

# Auto-commit and push script for PrivateFreelanceFlow (PFF)
# Generates structured commit messages based on what actually changed.
#
# Message format: <type>(<scope>): <description>
#   type  = feat | fix | refactor | style | docs | chore | test
#   scope = agents | protocols | contracts | types | api | flows | utils | config | project
#
# Examples:
#   feat(agents): add client and freelancer agent implementations
#   feat(protocols): add BITE client and conditional encryption
#   chore(config): update dependencies and tsconfig

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
LOG_FILE="$REPO_ROOT/logs/auto-commit.log"
INTERVAL=60  # seconds

mkdir -p "$REPO_ROOT/logs"

log() {
    echo "[$(date '+%Y-%m-%d %H:%M:%S')] $1" | tee -a "$LOG_FILE"
}

# ---------------------------------------------------------------------------
# Determine the conventional-commit type (feat, fix, refactor, …)
# ---------------------------------------------------------------------------
detect_type() {
    local added="$1" modified="$2" deleted="$3"

    # If only deletions → chore
    if [[ -z "$added" && -z "$modified" && -n "$deleted" ]]; then
        echo "chore"; return
    fi

    # New files → feat
    if [[ -n "$added" ]]; then
        echo "feat"; return
    fi

    # Config / dependency changes → chore
    if echo "$modified" | grep -qE "(package\.json|tsconfig|\.env|\.gitignore)"; then
        echo "chore"; return
    fi

    # Test files → test
    if echo "$modified" | grep -qE "(test|spec)\.(ts|tsx)$"; then
        echo "test"; return
    fi

    # Docs → docs
    if echo "$modified" | grep -qE "\.(md|txt)$" && ! echo "$modified" | grep -qvE "\.(md|txt)$"; then
        echo "docs"; return
    fi

    echo "feat"
}

# ---------------------------------------------------------------------------
# Determine the scope from file paths
# ---------------------------------------------------------------------------
detect_scope() {
    local all_files="$1"
    local has_agents=false has_protocols=false has_contracts=false
    local has_types=false has_api=false has_flows=false
    local has_utils=false has_config=false has_scripts=false

    while IFS= read -r f; do
        [[ -z "$f" ]] && continue
        case "$f" in
            src/agents/*)       has_agents=true ;;
            src/protocols/*)    has_protocols=true ;;
            src/contracts/*)    has_contracts=true ;;
            src/types/*)        has_types=true ;;
            src/api/*)          has_api=true ;;
            src/flows/*)        has_flows=true ;;
            src/utils/*)        has_utils=true ;;
            scripts/*)          has_scripts=true ;;
            *.json|*.config.*|.env*|.gitignore|tsconfig.*)
                                has_config=true ;;
        esac
    done <<< "$all_files"

    local scopes=()
    $has_agents    && scopes+=("agents")
    $has_protocols && scopes+=("protocols")
    $has_contracts && scopes+=("contracts")
    $has_types     && scopes+=("types")
    $has_api       && scopes+=("api")
    $has_flows     && scopes+=("flows")
    $has_utils     && scopes+=("utils")
    $has_scripts   && scopes+=("scripts")
    $has_config    && scopes+=("config")

    if [[ ${#scopes[@]} -eq 0 ]]; then
        echo "project"
    elif [[ ${#scopes[@]} -eq 1 ]]; then
        echo "${scopes[0]}"
    else
        local IFS=","
        echo "${scopes[*]}"
    fi
}

# ---------------------------------------------------------------------------
# Build a human-readable description of the changes
# ---------------------------------------------------------------------------
describe_changes() {
    local added="$1" modified="$2" deleted="$3"
    local all_files="$4"
    local desc=""

    # --- Types ---
    if echo "$all_files" | grep -q "src/types/"; then
        if echo "$added" | grep -q "src/types/"; then
            desc="${desc:+$desc, }add type definitions and state machine"
        else
            desc="${desc:+$desc, }update type definitions"
        fi
    fi

    # --- Utils: crypto ---
    if echo "$all_files" | grep -q "src/utils/crypto"; then
        if echo "$added" | grep -q "src/utils/crypto"; then
            desc="${desc:+$desc, }add crypto utilities (AES-256-GCM, hashing, signing)"
        else
            desc="${desc:+$desc, }update crypto utilities"
        fi
    fi

    # --- Protocols: BITE client ---
    if echo "$all_files" | grep -q "src/protocols/bite-client"; then
        if echo "$added" | grep -q "src/protocols/bite-client"; then
            desc="${desc:+$desc, }add BITE client and conditional encryption"
        else
            desc="${desc:+$desc, }update BITE client"
        fi
    fi

    # --- Protocols: CDP client ---
    if echo "$all_files" | grep -q "src/protocols/cdp-client"; then
        if echo "$added" | grep -q "src/protocols/cdp-client"; then
            desc="${desc:+$desc, }add CDP wallet client"
        else
            desc="${desc:+$desc, }update CDP client"
        fi
    fi

    # --- Protocols: x402 ---
    if echo "$all_files" | grep -q "src/protocols/x402"; then
        if echo "$added" | grep -q "src/protocols/x402"; then
            desc="${desc:+$desc, }add x402 payment protocol client"
        else
            desc="${desc:+$desc, }update x402 client"
        fi
    fi

    # --- Protocols: AP2/A2A ---
    if echo "$all_files" | grep -q "src/protocols/a[2p]"; then
        if echo "$added" | grep -q "src/protocols/a[2p]"; then
            desc="${desc:+$desc, }add AP2/A2A protocol clients"
        else
            desc="${desc:+$desc, }update protocol clients"
        fi
    fi

    # --- Contracts: JobRegistry ---
    if echo "$all_files" | grep -q "src/contracts/"; then
        if echo "$added" | grep -q "src/contracts/"; then
            desc="${desc:+$desc, }add in-memory job registry"
        else
            desc="${desc:+$desc, }update job registry"
        fi
    fi

    # --- Agents ---
    if echo "$all_files" | grep -q "src/agents/"; then
        local agent_files=$(echo "$all_files" | grep "src/agents/" | xargs -I{} basename {} .ts 2>/dev/null | sort -u | tr '\n' ',' | sed 's/,$//')
        if echo "$added" | grep -q "src/agents/"; then
            desc="${desc:+$desc, }add ${agent_files} agent(s)"
        else
            desc="${desc:+$desc, }update ${agent_files} agent(s)"
        fi
    fi

    # --- Flows ---
    if echo "$all_files" | grep -q "src/flows/"; then
        if echo "$added" | grep -q "src/flows/"; then
            desc="${desc:+$desc, }add AP2 freelance flow orchestrator"
        else
            desc="${desc:+$desc, }update flow orchestrator"
        fi
    fi

    # --- API ---
    if echo "$all_files" | grep -q "src/api/"; then
        if echo "$added" | grep -q "src/api/"; then
            desc="${desc:+$desc, }add Express API server and routes"
        else
            desc="${desc:+$desc, }update API server"
        fi
    fi

    # --- Demo ---
    if echo "$all_files" | grep -q "src/demo"; then
        if echo "$added" | grep -q "src/demo"; then
            desc="${desc:+$desc, }add demo runner script"
        else
            desc="${desc:+$desc, }update demo script"
        fi
    fi

    # --- Dependencies ---
    if echo "$all_files" | grep -q "package\.json"; then
        desc="${desc:+$desc, }update dependencies"
    fi

    # --- Config files ---
    if echo "$all_files" | grep -qE "(tsconfig)"; then
        desc="${desc:+$desc, }update config"
    fi

    # --- Scripts ---
    if echo "$all_files" | grep -q "^scripts/"; then
        desc="${desc:+$desc, }update build scripts"
    fi

    # --- Deletions ---
    if [[ -n "$deleted" ]]; then
        local del_count=$(echo "$deleted" | wc -l | xargs)
        desc="${desc:+$desc, }remove $del_count file(s)"
    fi

    # Fallback
    if [[ -z "$desc" ]]; then
        local file_count=$(echo "$all_files" | wc -l | xargs)
        local first_file=$(echo "$all_files" | head -1 | xargs basename 2>/dev/null || echo "files")
        if [[ $file_count -eq 1 ]]; then
            desc="update $first_file"
        else
            desc="update $file_count files"
        fi
    fi

    echo "$desc"
}

# ---------------------------------------------------------------------------
# Main: generate full commit message
# ---------------------------------------------------------------------------
generate_commit_message() {
    local added=$(git diff --cached --name-only --diff-filter=A)
    local modified=$(git diff --cached --name-only --diff-filter=M)
    local deleted=$(git diff --cached --name-only --diff-filter=D)
    local all_files=$(git diff --cached --name-only)

    local type=$(detect_type "$added" "$modified" "$deleted")
    local scope=$(detect_scope "$all_files")
    local desc=$(describe_changes "$added" "$modified" "$deleted" "$all_files")

    echo "${type}(${scope}): ${desc}"
}

# ---------------------------------------------------------------------------
# Commit + push
# ---------------------------------------------------------------------------
do_commit() {
    cd "$REPO_ROOT" || { log "Failed to navigate to repo root"; return 1; }

    if [[ -z $(git status -s) ]]; then
        return 0
    fi

    log "Changes detected:"
    git status -s >> "$LOG_FILE"

    git add .

    local commit_msg=$(generate_commit_message)
    log "Commit: $commit_msg"

    git commit -m "$commit_msg"

    log "Pushing to origin/main..."
    if git push origin main 2>&1 | tee -a "$LOG_FILE"; then
        log "Pushed successfully."
    else
        log "Push failed."
        return 1
    fi
}

# ---------------------------------------------------------------------------
# Entry point
# ---------------------------------------------------------------------------
case "${1:-}" in
    --once)
        log "Running single commit check..."
        do_commit
        ;;
    --watch|"")
        log "Auto-commit started (interval: ${INTERVAL}s)"
        while true; do
            do_commit
            sleep $INTERVAL
        done
        ;;
    --help)
        echo "Usage: $0 [--once|--watch|--help]"
        echo "  --once   Run once and exit"
        echo "  --watch  Run continuously (default)"
        echo "  --help   Show this help"
        ;;
    *)
        echo "Unknown option: $1"
        echo "Use --help for usage"
        exit 1
        ;;
esac
