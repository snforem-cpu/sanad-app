.section .multiboot, "a"
.align 8
.long 0xe85250d6
.long 0
.long 24
.long -(0xe85250d6 + 24)
.short 0
.short 0
.long 8
.section .text
.code32
.global _start
.extern kernel_main
_start:
cli
mov $stack_top,%esp
call kernel_main
1: cli
hlt
jmp 1b
.section .bss
.align 16
.skip 16384
stack_top:
.section .note.GNU-stack,"",@progbits
