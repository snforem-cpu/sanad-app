ENTRY(_start)
SECTIONS { . = 1M; .multiboot : { *(.multiboot) } .text : { *(.text*) } .usertext ALIGN(4096) : { *(.usertext) } .rodata : { *(.rodata*) } .data : { *(.data*) } .bss : { *(COMMON) *(.bss*) } }
