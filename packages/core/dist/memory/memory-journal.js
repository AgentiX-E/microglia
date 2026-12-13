export class MemoryJournal {
    events = [];
    runs = [];
    knowledge = new Map();
    erasures = [];
    load() {
        return Promise.resolve({
            events: [...this.events],
            runs: [...this.runs],
            knowledge: [...this.knowledge.values()],
        });
    }
    appendEvent(event) {
        this.events.push(event);
        return Promise.resolve();
    }
    appendRun(run) {
        this.runs.push(run);
        return Promise.resolve();
    }
    writeKnowledge(item) {
        this.knowledge.set(item.id, item);
        return Promise.resolve();
    }
    rewrite(snapshot) {
        this.events = [...snapshot.events];
        this.runs = [...snapshot.runs];
        this.knowledge = new Map(snapshot.knowledge.map((item) => [item.id, item]));
        return Promise.resolve();
    }
    appendErasure(tombstone) {
        // Held in memory for the same reason the log is: a test can assert the
        // tombstone exists without a directory on disk.
        this.erasures.push(tombstone);
        return Promise.resolve();
    }
    close() {
        return Promise.resolve();
    }
}
//# sourceMappingURL=memory-journal.js.map